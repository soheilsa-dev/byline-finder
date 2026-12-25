import json,sys,hashlib
sys.stdout.reconfigure(encoding='utf8')
D,a,b=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
r=json.load(open(D+'/digest.json',encoding='utf8')); r.sort(key=lambda x:hashlib.md5(x['id'].encode()).hexdigest())
for i,x in list(enumerate(r))[a:b]:
  o=x['o']; c=o['cite']; u=o['finalUrl'].split('//')[1][:95]
  same=o['finalUrl'].rstrip('/').split('//')[1]==o['url'].rstrip('/').split('//')[1]
  print(f"#{i} {o['lang']} {u}{'' if same else ' <-REDIR '+o['url'].split('//')[1][:60]}")
  print(f" CITE {c['title'][:60]} | {'; '.join(c['authors'])[:60]} | {c['date'][:18]} | {(c['site'] or c['publisher'])[:30]}")
  print(f" T {x['title'][:75]}"+(f" H1 {x['h1'][:60]}" if x['h1'][:25]!=x['title'][:25] else ''))
  if x['metas']: print(' M '+' ; '.join(x['metas'])[:260])
  for l in x['ld'][:2]:
    if l[2] or l[3]: print(f" L {l[0][:18]} {'; '.join(l[2])[:80]} {l[3][:10]} {l[4][:25] if len(l)>4 else ''}")
  print(' V '+' / '.join(l[:48] for l in x['near'][1:10])[:230])
  if x['dates']: print(' D '+' / '.join(l[:60] for l in x['dates'][:4])[:170])
