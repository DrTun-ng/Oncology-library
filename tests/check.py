import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
data = json.loads((root / 'data/documents.json').read_text(encoding='utf-8'))

valid_categories = ['lectures', 'trials', 'guidelines', 'protocols', 'calculators', 'other']
valid_formats = ['PDF', 'Word', 'PowerPoint', 'Excel', 'Video', 'Markdown', 'Link']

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
    'assets/calculators.js',
    'assets/style.css',
    'assets/calculators.css',
    'data/documents.json',
]
token_pattern = re.compile(r'\b(ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|ghs_[A-Za-z0-9]{20,})\b')

for rel in required_files:
    p = root / rel
    assert p.is_file(), f"Missing required file: {rel}"
    content = p.read_text(encoding='utf-8')
    assert not token_pattern.search(content), f"Potential hardcoded GitHub token found in {rel}"

print('PASS: JSON, unique IDs, categories, formats, local links, and no hardcoded tokens')
