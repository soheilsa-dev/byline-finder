# A second, disjoint sample (no site from the first corpus). Half is used to find general weaknesses, half stays unseen until the end.
# Usage: python sample_fresh.py <firstCorpus> <newCorpus> [n]
import json,random,re,sys,hashlib
from urllib.parse import urlsplit
src=open('bench/corpus/sample.py',encoding='utf8').read().split("random.shuffle(c)")[0].replace("d=sys.argv[1]; random.seed(20261225)","d=sys.argv[2]; random.seed(77)")
exec(src)
seen={dom(o['url']) for o in json.load(open(sys.argv[1]+'/index.json',encoding='utf8'))}
random.shuffle(c); n=int(sys.argv[3]) if len(sys.argv)>3 else 420; out=[]; lc={}; got={}
for x in c:
  try: s=urlsplit(x['url']); h=s.hostname or ''
  except ValueError: continue
  if SKIP.search(h) or not x['cite']['title'] or s.path in('','/'): continue
  dm=dom(x['url']); st=strat(x); lg=x['lang']
  if dm in seen or st=='pdf' or lc.get(lg,0)>=(200 if lg=='en' else 60 if lg=='fa' else 22) or got.get(st,0)>=n*.35: continue
  seen.add(dm); lc[lg]=lc.get(lg,0)+1; got[st]=got.get(st,0)+1
  out.append({**x,'stratum':st})
  if len(out)>=n: break
json.dump(out,open(d+'/sample.json','w',encoding='utf8'),ensure_ascii=False,indent=0); print(len(out),got,lc)
