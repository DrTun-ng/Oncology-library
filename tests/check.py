import json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
data=json.loads((root/'data/documents.json').read_text())
ids=set()
for d in data['documents']:
 assert d['id'] not in ids;ids.add(d['id'])
 assert d['category'] in ['lectures','trials','guidelines','protocols','calculators','other']
 assert isinstance(d['keywords'],list)
 if d['url'] and not d['url'].startswith('https://'):assert (root/d['url']).is_file(),d['url']
for p in ['index.html','assets/app.js','assets/style.css']:assert (root/p).is_file()
print('PASS: JSON, unique IDs, categories and local links')
