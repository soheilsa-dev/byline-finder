# Tuning half of the second sample: evidence next to v2 output. Never prints the unseen half.
# Usage: review.py <corpus2> stub | review.py <corpus2> <results.json> a b
import json,sys,hashlib,re
sys.stdout.reconfigure(encoding='utf8'); D=sys.argv[1]
r=json.load(open(D+'/digest.json',encoding='utf8')); r.sort(key=lambda x:hashlib.md5(x['id'].encode()).hexdigest())
tune=lambda x:int(hashlib.sha1(x['id'].encode()).hexdigest(),16)%2==0
if sys.argv[2]=='stub':
  json.dump({x['id']:dict(url=x['o']['url'],cls='N',authors='',date='',site='',titleFrom='',split='dev' if tune(x) else 'test') for x in r},open(D+'/labels.json','w',encoding='utf8'),ensure_ascii=False); print(sum(map(tune,r)),'tune of',len(r)); sys.exit()
v=json.load(open(sys.argv[2],encoding='utf8')); a,b=int(sys.argv[3]),int(sys.argv[4])
for i,x in list(enumerate([x for x in r if tune(x)]))[a:b]:
  o=x['o'];c=o['cite'];y=v[x['id']]; u=re.sub(r'%[0-9A-F]{2}.*','',o['finalUrl'].split('//')[1])[:75]
  print(f"#{i} {x['id']} {u}\n C {c['title'][:38]}|{';'.join(c['authors'])[:40]}|{c['date'][:16]}|{(c['site'] or c['publisher'])[:22]}\n T {x['title'][:80]}"+(f" H {x['h1'][:40]}" if x['h1'][:20]!=x['title'][:20] else ''))
  print(' V '+'/'.join(t[:34] for t in x['near'][1:8])[:150]+(' D '+'/'.join(d[:40] for d in x['dates'][:3]) if x['dates'] else ''))
  print(' => BLOCKED '+y['blocked'] if y.get('blocked') else f" => {';'.join(('@' if n['org'] else '')+n['n'] for n in y.get('author') or []) or '-'} <{y.get('asrc') or ''}> | {y.get('date') or '-'} <{y.get('dsrc') or ''}> | {y.get('site') or '-'} | {(y.get('title') or '')[:40]} | {y.get('cls')}")
