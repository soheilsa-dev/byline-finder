# Append human labels. stdin lines: idx|class|authors ; sep, @ = organisation, / = acceptable alternative, - = none|date (/ alternatives)|site|title code (H = only h1 correct, T = only <title> correct, blank = either)
import json,sys,hashlib,os
D=sys.argv[1]; r=json.load(open(D+'/digest.json',encoding='utf8')); r.sort(key=lambda x:hashlib.md5(x['id'].encode()).hexdigest())
f=D+'/labels.json'; L=json.load(open(f,encoding='utf8')) if os.path.exists(f) else {}
for l in sys.stdin.buffer.read().decode('utf8').splitlines():
  if not l.strip(): continue
  p=[x.strip() for x in l.split('|')]+['']*6
  x=r[int(p[0])]
  L[x['id']]=dict(url=x['o']['url'],cls=p[1],authors=p[2],date=p[3],site=p[4],titleFrom=p[5])
json.dump(L,open(f,'w',encoding='utf8'),ensure_ascii=False,indent=0); print(len(L),'labelled of',len(r))
