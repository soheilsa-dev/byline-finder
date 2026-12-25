# Fixed dev / held-out split by page id. Rules are tuned on dev only; held-out is only scored.
import json, collections, hashlib, sys
f = sys.argv[1] + '/labels.json'
L = json.load(open(f, encoding='utf8'))
for k, v in L.items():
    v['split'] = 'test' if int(hashlib.sha1(k.encode()).hexdigest(), 16) % 100 < 35 else 'dev'
json.dump(L, open(f, 'w', encoding='utf8'), ensure_ascii=False, indent=0)
print(collections.Counter(v['cls'] for v in L.values()))
print(collections.Counter((v['split'], 'unusable' if v['cls'] == 'X' else 'usable') for v in L.values()))
