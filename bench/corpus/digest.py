# Labelling digest, written independently of the extractor (Python/BeautifulSoup): shows the raw evidence a human reads.
import json,re,sys,concurrent.futures as cf
from bs4 import BeautifulSoup
D=sys.argv[1]
MON=r'(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|gen|mag|giu|lug|ago|set|ott|dic|ene|abr|janv|févr|mars|avr|mai|juin|juil|août|déc|mär|okt|dez|ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık|янв|фев|мар|апр|мая|июн|июл|авг|сен|окт|ноя|дек|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر|فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند|ژانویه|فوریه|آوریل|ژوئن|ژوئیه|اوت|سپتامبر|اکتبر|نوامبر|دسامبر)'
DT=re.compile(r'\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4}|(?:19|20)\d\d[-/.年]\s*\d{1,2}|[\d۰-۹٠-٩]{1,2}\.?\s*(?:de\s+)?'+MON+r'|'+MON+r'\w*\.?\s+\d{1,4}|[۰-۹]{4}/[۰-۹]{1,2}',re.I)
BY=re.compile(r'^(by|von|par|por|di|da|yazar|автор|نویسنده|کاتب|بقلم|كتب|text|words|written|author|文|記者|作者|来源|來源|autor|auteur|door|نوشته|خبرنگار)\b|\b(written by|posted by|staff|correspondent|reporter)\b|記者|作者|来源|責任編集',re.I)
def names(a):
  if isinstance(a,list): return [n for x in a for n in names(x)]
  if isinstance(a,dict): return [str(a.get('name') or a.get('@id',''))[:60]+('' if a.get('@type')!='Organization' else '(O)')]
  return [str(a)[:60]] if a else []
def ld(o,out):
  if isinstance(o,list): [ld(x,out) for x in o]
  elif isinstance(o,dict):
    if any(k in o for k in('datePublished','author','headline')): out.append((str(o.get('@type'))[:30],str(o.get('headline') or o.get('name') or '')[:50],names(o.get('author')),str(o.get('datePublished',''))[:16],','.join(names(o.get('publisher')))[:40]))
    for v in o.values():
      if isinstance(v,(dict,list)): ld(v,out)
def one(o):
  try: raw=open(f"{D}/html/{o['id']}.html",'rb').read()
  except OSError: return None
  m=re.search(r'charset=([\w-]+)',o['contentType']); s=BeautifulSoup(raw,'lxml',from_encoding=m and m[1])
  L=[]; x=[]
  for j in s.find_all('script',type=re.compile('ld\+json')):
    try: ld(json.loads(j.string or '',strict=False),x)
    except Exception: x.append(('BADJSON',(j.string or '')[:80],[], '', ''))
  metas=[]
  for t in s.find_all('meta'):
    k=str(t.get('name') or t.get('property') or t.get('itemprop') or ''); v=re.sub(r'\s+',' ',str(t.get('content') or ''))[:70]
    if v and re.search(r'author|creator|byl|publish|date|issued|created|site_name|reporter',k,re.I) and not re.search(r'updated|modif|url|article:publisher|expir|fb:|validat',k,re.I): metas.append(k+'='+v)
  ti=(s.title.get_text() if s.title else '').strip()[:110]; h=s.find('h1'); h1=re.sub(r'\s+',' ',h.get_text(' ')).strip()[:110] if h else ''
  for t in s(['script','style','noscript','template','svg']): t.decompose()
  body=s.body or s; lines=[re.sub(r'\s+',' ',l).strip() for l in body.get_text('\n').split('\n')]; lines=[l for l in lines if l]
  # merge to visible lines; look near the headline first
  hi=next((i for i,l in enumerate(lines) if h1 and len(l)>5 and l[:30]==h1[:30]),0)
  near=[l[:70] for l in lines[max(0,hi-3):hi+9]]
  dl=[(i,l[:90]) for i,l in enumerate(lines) if len(l)<140 and (DT.search(l) or BY.search(l))]
  dl.sort(key=lambda p:abs(p[0]-hi)); dl=[l for _,l in dl if l not in near][:7]
  tail=[l[:80] for l in lines[-60:] if re.search(r'©|copyright|published|updated',l,re.I)][:1]
  return dict(id=o['id'],o=o,title=ti,h1=h1,metas=list(dict.fromkeys(metas))[:9],ld=x[:3],near=near,dates=dl,tail=tail,n=sum(map(len,lines)))
if __name__=='__main__':
  idx=[o for o in json.load(open(D+'/index.json',encoding='utf8')) if o.get('status')==200 and o['stratum']!='pdf' and 'html' in o['contentType'].lower()]
  with cf.ProcessPoolExecutor(6) as ex: r=[x for x in ex.map(one,idx,chunksize=8) if x]
  json.dump(r,open(D+'/digest.json','w',encoding='utf8'),ensure_ascii=False)
  print(len(r), sum(1 for x in r if x['n']<400),'nearly empty')
