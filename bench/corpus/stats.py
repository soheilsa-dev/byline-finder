import json,collections,sys
x=json.load(open(sys.argv[1]+'/index.json',encoding='utf8'))
ok=[o for o in x if o.get('status')==200]
print('ok',len(ok),collections.Counter(o['stratum'] for o in ok)); print(collections.Counter(o['lang'] for o in ok if o['stratum']!='pdf'))
print(collections.Counter(o['contentType'].split(';')[0] for o in ok).most_common(8))
