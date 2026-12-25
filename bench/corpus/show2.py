# terse view: only undecided evidence. usage: show2.py corpus a b
import json,sys,hashlib,re
sys.stdout.reconfigure(encoding='utf8')
D,a,b=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
r=json.load(open(D+'/digest.json',encoding='utf8')); r.sort(key=lambda x:hashlib.md5(x['id'].encode()).hexdigest())
for i,x in list(enumerate(r))[a:b]:
  o=x['o'];c=o['cite']; u=re.sub(r'%[0-9A-F]{2}.*','',o['finalUrl'].split('//')[1])[:70]; h=lambda s:s.split('//')[1].rstrip('/').replace('www.','')
  red=h(o['finalUrl'])[-25:]!=h(o['url'])[-25:]
  print(f"#{i} {u}{' <-R '+o['url'].split('//')[1][-40:] if red else ''}")
  print(f" C {c['title'][:38]}|{';'.join(c['authors'])[:40]}|{c['date'][:16]}|{(c['site'] or c['publisher'])[:22]}")
  print(f" T {x['title'][:60]}"+(f" H {x['h1'][:40]}" if x['h1'][:20]!=x['title'][:20] else ''))
  m=[re.sub(r'(:\d\d)+(\.\d+)?([+-][\d:]+|Z)?$','',k.replace('article:','').replace('published_time','pt')[:58]) for k in x['metas'] if not re.search('twitter:creator|parsely|cXense|facebook.com',k)]
  if m: print(' M '+';'.join(m)[:210])
  l=[f"{l[0][:12]} {';'.join(l[2])[:50]} {l[3][:10]}" for l in x['ld'][:3] if len(l)>4 and (l[2] or l[3])]
  if l: print(' L '+' | '.join(l[:2]))
  print(' V '+'/'.join(v[:34] for v in x['near'][2:9])[:170])
  if x['dates']: print(' D '+'/'.join(d[:44] for d in x['dates'][:3])[:125])
