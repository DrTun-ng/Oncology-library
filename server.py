#!/usr/bin/env python3
"""Local development server for Oncology-Library with safe localhost-only upload & verbatim article extraction."""

import base64
import io
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SAFE_PATH_RE = re.compile(r'^(articles|documents|calculators)/[A-Za-z0-9._-]+$')
VALID_CATEGORIES = {'lectures', 'trials', 'guidelines', 'protocols', 'calculators', 'other'}
VALID_FORMATS = {'PDF', 'Word', 'PowerPoint', 'Excel', 'Video', 'Markdown', 'Link'}
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB
W_NS = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}


def is_safe_repo_path(rel_path: str) -> bool:
    if not isinstance(rel_path, str) or '..' in rel_path:
        return False
    return bool(SAFE_PATH_RE.match(rel_path))


def extract_docx_verbatim_markdown(raw_bytes: bytes) -> str:
    """Extract full verbatim text and tables from a .docx file without altering content."""
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        if 'word/document.xml' not in zf.namelist():
            raise ValueError('Tệp .docx không chứa word/document.xml hợp lệ.')
        root = ET.fromstring(zf.read('word/document.xml'))

    body = root.find('w:body', W_NS)
    if body is None:
        return ''

    blocks = []
    for child in body:
        tag = child.tag.split('}')[-1]
        if tag == 'p':
            txt = ''.join(t.text or '' for t in child.findall('.//w:t', W_NS)).strip()
            if not txt:
                continue
            pstyle = child.find('./w:pPr/w:pStyle', W_NS)
            style_val = (pstyle.attrib.get(f'{{{W_NS["w"]}}}val', '') if pstyle is not None else '').lower()
            if 'heading1' in style_val or style_val == 'title':
                blocks.append(f'# {txt}')
            elif 'heading2' in style_val:
                blocks.append(f'## {txt}')
            elif 'heading3' in style_val:
                blocks.append(f'### {txt}')
            elif 'heading4' in style_val:
                blocks.append(f'#### {txt}')
            else:
                blocks.append(txt)
        elif tag == 'tbl':
            rows = []
            for tr in child.findall('.//w:tr', W_NS):
                cells = []
                for tc in tr.findall('./w:tc', W_NS):
                    parts = []
                    for p in tc.findall('.//w:p', W_NS):
                        pt = ''.join(t.text or '' for t in p.findall('.//w:t', W_NS)).strip()
                        if pt:
                            parts.append(pt)
                    cell_text = ' '.join(parts).replace('|', '\\|')
                    cells.append(cell_text)
                if any(c.strip() for c in cells):
                    rows.append(cells)
            if rows:
                col_count = max(len(r) for r in rows)
                norm_rows = [r + [''] * (col_count - len(r)) for r in rows]
                md_tbl = [
                    '| ' + ' | '.join(norm_rows[0]) + ' |',
                    '| ' + ' | '.join(['---'] * col_count) + ' |',
                ]
                for r in norm_rows[1:]:
                    md_tbl.append('| ' + ' | '.join(r) + ' |')
                blocks.append('\n'.join(md_tbl))

    return '\n\n'.join(blocks).strip() + '\n'


class OncologyHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        if self.path.startswith('/data/documents.json') or self.path.startswith('/api/') or self.path.startswith('/articles/'):
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _send_json(self, code: int, payload: dict):
        raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get('Content-Length', '0') or '0')
        if length <= 0 or length > MAX_UPLOAD_BYTES * 2:
            raise ValueError('Kích thước dữ liệu gửi lên không hợp lệ hoặc vượt quá 50 MB.')
        raw = self.rfile.read(length)
        return json.loads(raw.decode('utf-8'))

    def do_GET(self):
        if self.path == '/api/local-status':
            self._send_json(200, {'ok': True, 'mode': 'local', 'root': ROOT.name, 'docxExtract': True})
            return
        if self.path == '/api/local-list-documents':
            docs_dir = ROOT / 'documents'
            files = []
            if docs_dir.is_dir():
                for p in sorted(docs_dir.rglob('*')):
                    if p.is_file() and not p.name.startswith('.'):
                        rel = p.relative_to(ROOT).as_posix()
                        files.append({'path': rel, 'name': p.name, 'size': p.stat().st_size})
            self._send_json(200, {'ok': True, 'files': files})
            return
        super().do_GET()

    def do_POST(self):
        if self.path == '/api/local-extract-article':
            try:
                body = self._read_json_body()
                rel_path = str(body.get('articlePath', '')).strip()
                filename = str(body.get('filename', '')).strip()
                content_b64 = str(body.get('contentBase64', ''))
                if not rel_path.startswith('articles/') or not is_safe_repo_path(rel_path) or not rel_path.endswith('.md'):
                    self._send_json(400, {'ok': False, 'error': f'Đường dẫn bài viết không hợp lệ: {rel_path}'})
                    return
                raw = base64.b64decode(content_b64, validate=True)
                if len(raw) == 0:
                    self._send_json(400, {'ok': False, 'error': 'Tệp rỗng (0 byte).'})
                    return
                if len(raw) > MAX_UPLOAD_BYTES:
                    self._send_json(413, {'ok': False, 'error': 'Tệp vượt quá giới hạn 50 MB.'})
                    return

                ext = filename.rsplit('.', 1)[-1].lower() if '.' in filename else ''
                if ext == 'docx':
                    md_text = extract_docx_verbatim_markdown(raw)
                elif ext in ('md', 'txt'):
                    md_text = raw.decode('utf-8', errors='replace')
                    if not md_text.endswith('\n'):
                        md_text += '\n'
                else:
                    self._send_json(400, {'ok': False, 'error': f'Chỉ hỗ trợ trích xuất nguyên văn từ .docx, .md hoặc .txt (nhận .{ext}).'})
                    return

                target = (ROOT / rel_path).resolve()
                if ROOT not in target.parents:
                    self._send_json(400, {'ok': False, 'error': 'Đường dẫn ngoài thư mục dự án.'})
                    return
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(md_text, encoding='utf-8')
                self._send_json(200, {
                    'ok': True,
                    'articlePath': rel_path,
                    'chars': len(md_text),
                    'markdown': md_text
                })
            except Exception as exc:
                self._send_json(400, {'ok': False, 'error': str(exc)})
            return

        if self.path == '/api/local-upload':
            try:
                body = self._read_json_body()
                rel_path = str(body.get('path', '')).strip()
                content_b64 = str(body.get('contentBase64', ''))
                if not is_safe_repo_path(rel_path):
                    self._send_json(400, {'ok': False, 'error': f'Đường dẫn tệp không hợp lệ: {rel_path}'})
                    return
                raw = base64.b64decode(content_b64, validate=True)
                if len(raw) == 0:
                    self._send_json(400, {'ok': False, 'error': 'Tệp rỗng (0 byte).'})
                    return
                if len(raw) > MAX_UPLOAD_BYTES:
                    self._send_json(413, {'ok': False, 'error': 'Tệp vượt quá giới hạn 50 MB.'})
                    return
                target = (ROOT / rel_path).resolve()
                if ROOT not in target.parents:
                    self._send_json(400, {'ok': False, 'error': 'Đường dẫn ngoài thư mục dự án.'})
                    return
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(raw)
                self._send_json(200, {'ok': True, 'path': rel_path, 'size': len(raw)})
            except Exception as exc:
                self._send_json(400, {'ok': False, 'error': str(exc)})
            return

        if self.path == '/api/local-save-json':
            try:
                body = self._read_json_body()
                docs = body.get('documents')
                repo = str(body.get('repository', '') or '')
                drive_folder = str(body.get('driveFolder', '') or '')
                drive_root_id = str(body.get('driveRootFolderId', '') or '')
                google_client_id = str(body.get('googleClientId', '') or '')
                if not isinstance(docs, list):
                    self._send_json(400, {'ok': False, 'error': 'Trường documents phải là mảng.'})
                    return
                seen = set()
                for d in docs:
                    if not isinstance(d, dict):
                        raise ValueError('Mục tài liệu không hợp lệ.')
                    doc_id = str(d.get('id', '')).strip()
                    if not doc_id or doc_id in seen:
                        raise ValueError(f'ID không hợp lệ hoặc trùng lặp: {doc_id}')
                    seen.add(doc_id)
                    if d.get('category') not in VALID_CATEGORIES:
                        raise ValueError(f'Danh mục không hợp lệ: {d.get("category")}')
                    if d.get('format') not in VALID_FORMATS:
                        raise ValueError(f'Định dạng không hợp lệ: {d.get("format")}')
                payload = {'repository': repo}
                if drive_folder:
                    payload['driveFolder'] = drive_folder
                if drive_root_id:
                    payload['driveRootFolderId'] = drive_root_id
                payload['googleClientId'] = google_client_id
                folders = body.get('folders', [])
                if isinstance(folders, list):
                    payload['folders'] = folders
                payload['documents'] = docs
                out = json.dumps(payload, ensure_ascii=False, indent=2) + '\n'
                (ROOT / 'data' / 'documents.json').write_text(out, encoding='utf-8')
                self._send_json(200, {'ok': True, 'count': len(docs)})
            except Exception as exc:
                self._send_json(400, {'ok': False, 'error': str(exc)})
            return

        if self.path == '/api/local-delete-file':
            try:
                body = self._read_json_body()
                rel_path = str(body.get('path', '')).strip()
                if not is_safe_repo_path(rel_path):
                    self._send_json(400, {'ok': False, 'error': f'Đường dẫn tệp không hợp lệ: {rel_path}'})
                    return
                target = (ROOT / rel_path).resolve()
                if ROOT not in target.parents:
                    self._send_json(400, {'ok': False, 'error': 'Đường dẫn ngoài thư mục dự án.'})
                    return
                if target.is_file():
                    target.unlink()
                self._send_json(200, {'ok': True, 'deleted': rel_path})
            except Exception as exc:
                self._send_json(400, {'ok': False, 'error': str(exc)})
            return

        self._send_json(404, {'ok': False, 'error': 'Endpoint không tồn tại.'})


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(('127.0.0.1', port), OncologyHandler)
    print(f'Serving Oncology-Library on http://127.0.0.1:{port}/ (local upload + verbatim docx enabled)', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
