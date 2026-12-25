# Evidence for labelling the unseen half of a second sample. Never loads extractor output. usage: showunseen.py corpus a b
import json,sys,hashlib,re
sys.stdout.reconfigure(encoding='utf8')
D,a,b=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
r=json.load(open(D+'/digest.json',encoding='utf8')); r.sort(key=lambda x:hashlib.md5(x['id'].encode()).hexdigest())
r=[x for x in r if int(hashlib.sha1(x['id'].encode()).hexdigest(),16)%2]
for i,x in list(enumerate(r))[a:b]:
  o=x['o'];c=o['cite']; u=re.sub(r'%[0-9A-F]{2}.*','',o['finalUrl'].split('//')[1])[:85]; h=lambda s:s.split('//')[1].rstrip('/').replace('www.','')
  red=h(o['finalUrl'])[-25:]!=h(o['url'])[-25:]
  print(f"#{i} {u}{' <-R '+o['url'].split('//')[1][-50:] if red else ''}")
  print(f" C {c['title'][:50]}|{';'.join(c['authors'])[:40]}|{c['date'][:16]}|{(c['site'] or c['publisher'])[:22]}")
  print(f" T {x['title'][:80]}"+(f" H {x['h1'][:50]}" if x['h1'][:20]!=x['title'][:20] else ''))
  m=[re.sub(r'(:\d\d)+(\.\d+)?([+-][\d:]+|Z)?$','',k.replace('article:','').replace('published_time','pt')[:60]) for k in x['metas'] if not re.search('twitter:creator|parsely|cXense|facebook.com',k)]
  if m: print(' M '+';'.join(m)[:260])
  l=[f"{l[0][:12]} {';'.join(l[2])[:60]} {l[3][:10]}" for l in x['ld'][:3] if len(l)>4 and (l[2] or l[3])]
  if l: print(' L '+' | '.join(l[:2]))
  print(' V '+'/'.join(v[:44] for v in x['near'][1:10])[:260])
  if x['dates']: print(' D '+'/'.join(d[:48] for d in x['dates'][:4])[:170])
  if x['tail']: print(' E '+'/'.join(t[:50] for t in x['tail'][-3:])[:130])
