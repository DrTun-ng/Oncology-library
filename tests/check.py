import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
data = json.loads((root / 'data/documents.json').read_text(encoding='utf-8'))

valid_categories = ['lectures', 'trials', 'guidelines', 'protocols', 'calculators', 'other']
valid_formats = ['PDF', 'Word', 'PowerPoint', 'Excel', 'Video', 'Markdown', 'Link']

if 'folders' in data:
    assert isinstance(data['folders'], list), "folders must be a list"
    folder_ids = set()
    for fl in data['folders']:
        assert fl.get('id') and fl['id'] not in folder_ids, f"Invalid or duplicate folder ID: {fl}"
        folder_ids.add(fl['id'])
        assert fl.get('name'), f"Folder missing name: {fl}"
        assert fl.get('category') in valid_categories, f"Invalid folder category: {fl}"

ids = set()
for d in data['documents']:
    assert d['id'] not in ids, f"Duplicate ID: {d['id']}"
    ids.add(d['id'])
    assert d['category'] in valid_categories, f"Invalid category: {d['category']}"
    assert d['format'] in valid_formats, f"Invalid format: {d['format']}"
    assert isinstance(d['keywords'], list), f"Keywords must be a list: {d['id']}"
    url = d.get('url', '')
    if url and not url.startswith('https://'):
        assert (root / url).is_file(), f"Missing local file: {url}"
    cp = d.get('contentPath', '')
    if cp:
        assert (root / cp).is_file(), f"Missing contentPath file: {cp}"

required_files = [
    'index.html',
    'calculators.html',
    'assets/app.js',
    'assets/drive.js',
    'assets/storage-db.js',
    'assets/calculators.js',
    'assets/style.css',
    'assets/calculators.css',
    'data/documents.json',
    'docs/GOOGLE_DRIVE_SETUP.md',
]
secret_pattern = re.compile(
    r'(\bghp_[A-Za-z0-9]{20,}\b|\bgho_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b|\bghs_[A-Za-z0-9]{20,}\b|\bGOCSPX-[A-Za-z0-9_-]{12,}\b|BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY)'
)

for rel in required_files:
    p = root / rel
    assert p.is_file(), f"Missing required file: {rel}"
    content = p.read_text(encoding='utf-8')
    assert not secret_pattern.search(content), f"Potential hardcoded secret found in {rel}"

# Security invariant: access token must never be stored in localStorage
for js_rel in ['assets/drive.js', 'assets/app.js', 'assets/storage-db.js']:
    js_text = (root / js_rel).read_text(encoding='utf-8')
    assert not re.search(r'localStorage\.setItem\([^)]*(token|access_token|accessToken|ghAuth)', js_text, re.I), (
        f"Forbidden token storage in localStorage detected in {js_rel}"
    )

print('PASS: JSON, unique IDs, categories, formats, local links, Drive modules, and security invariants')
