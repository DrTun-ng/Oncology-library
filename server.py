#!/usr/bin/env python3
"""Local development server for Oncology-Library with safe localhost-only file upload."""

import base64
import json
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ALLOWED_DIRS = ('articles', 'documents', 'calculators')
SAFE_PATH_RE = re.compile(r'^(articles|documents|calculators)/[A-Za-z0-9._-]+$')
VALID_CATEGORIES = {'lectures', 'trials', 'guidelines', 'protocols', 'calculators', 'other'}
VALID_FORMATS = {'PDF', 'Word', 'PowerPoint', 'Excel', 'Video', 'Markdown', 'Link'}
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB


def is_safe_repo_path(rel_path: str) -> bool:
    if not isinstance(rel_path, str) or '..' in rel_path:
        return False
    return bool(SAFE_PATH_RE.match(rel_path))


class OncologyHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        if self.path.startswith('/data/documents.json') or self.path.startswith('/api/'):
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
            self._send_json(200, {'ok': True, 'mode': 'local', 'root': ROOT.name})
            return
        super().do_GET()

    def do_POST(self):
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
                out = json.dumps({'repository': repo, 'documents': docs}, ensure_ascii=False, indent=2) + '\n'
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
    print(f'Serving Oncology-Library on http://127.0.0.1:{port}/ (local upload enabled)', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
