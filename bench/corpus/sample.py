# Stratified, seeded sample from the cited URLs: at most 1 page per site (3 for major news sites).
import json,random,re,sys
from urllib.parse import urlsplit
d=sys.argv[1]; random.seed(20261225)
c=json.load(open(d+'/candidates.json',encoding='utf8'))
SKIP=re.compile(r'archive\.(org|today|is|ph)|web\.archive|wikipedia|wikimedia|wikidata|books\.google|doi\.org|youtube|youtu\.be|twitter|x\.com$|facebook|instagram|worldcat|imdb|jstor|linkedin|webcitation|newspapers\.com|proquest|google\.')
FAMOUS='nytimes.com washingtonpost.com bbc.co.uk bbc.com theguardian.com cnn.com reuters.com apnews.com forbes.com bloomberg.com wsj.com time.com latimes.com usatoday.com npr.org nbcnews.com cbsnews.com abcnews.go.com theatlantic.com newyorker.com wired.com theverge.com techcrunch.com arstechnica.com vox.com politico.com economist.com ft.com independent.co.uk telegraph.co.uk dailymail.co.uk aljazeera.com dw.com lemonde.fr lefigaro.fr spiegel.de zeit.de faz.net elpais.com elmundo.es corriere.it repubblica.it globo.com folha.uol.com.br bbc.com/persian isna.ir irna.ir farsnews.ir tasnimnews.com mehrnews.com radiofarda.com nhk.or.jp asahi.com variety.com hollywoodreporter.com rollingstone.com billboard.com nature.com science.org who.int un.org nasa.gov nih.gov cdc.gov gov.uk nationalgeographic.com smithsonianmag.com britannica.com theconversation.com medium.com substack.com espn.com cnbc.com businessinsider.com hindustantimes.com thehindu.com indiatimes.com scmp.com japantimes.co.jp abc.net.au smh.com.au cbc.ca theglobeandmail.com irishtimes.com'.split()
SCH=re.compile(r'nature\.com|sciencedirect|springer|wiley|tandfonline|academic\.oup|cambridge\.org|ncbi|pubmed|plos|mdpi|frontiersin|biomedcentral|arxiv|sagepub|science\.org|pnas|ieee|acm\.org|jamanetwork|bmj|thelancet|cell\.com|researchgate|journals?\.|persee|scielo|cairn|hal\.|sid\.ir|elibrary')
def dom(u):
  h=urlsplit(u).hostname or ''; h=re.sub(r'^www\d?\.','',h.lower()); p=h.split('.')
  return '.'.join(p[-3:]) if len(p)>2 and len(p[-2])<=3 else '.'.join(p[-2:])
def strat(x):
  u=x['url'].lower(); h=urlsplit(u).hostname or ''; t=x['template']
  if re.search(r'\.pdf($|\?)',u): return 'pdf'
  if SCH.search(h): return 'scholarly'
  if re.search(r'(^|\.)(gov|gob|gouv|gc|go|mil|europa)(\.|$)|bund\.de|who\.int|un\.org|admin\.ch',h): return 'government'
  if re.search(r'blogspot|wordpress|medium\.com|substack|/blog|blog\.|livejournal|tumblr',u): return 'blog'
  if re.search(r'\.edu(\.|$)|\.ac\.|^uni-|\.uni-|museum|library|foundation|\.org(\.|$)',h): return 'institutional'
  if 'thesis' in t or 'report' in t: return 'report'
  if re.search(r'news|خبر|magazine|noticia|notícia|haber|press|article',t): return 'news'
  return 'web'
random.shuffle(c); per={}; got={}; out=[]
import os
prev=json.load(open(d+'/index.json',encoding='utf8')) if os.environ.get('TOPUP') else []
seen={dom(o['url']) for o in prev}
if prev: per={k:9 for k in seen}
Q={'scholarly':15,'government':35,'blog':30,'institutional':35,'news':70,'web':50,'pdf':40,'report':10} if prev else {'scholarly':80,'government':110,'blog':75,'institutional':120,'report':50,'news':220,'web':190,'pdf':170,'famous':150}
LQ={'en':90,'de':30,'ja':25,'ru':25,'fr':25,'ar':20,'pt':20} if prev else {'en':480,'fa':80}; lc={}
for pas in (0,1):
  for x in c:
    try: h=urlsplit(x['url']).hostname or ''
    except ValueError: continue
    if SKIP.search(h) or not x['cite']['title']: continue
    dm=dom(x['url']); fam=any(dm==f or h.endswith(f) for f in FAMOUS)
    if (pas==0)!=fam: continue
    s=strat(x)
    if urlsplit(x['url']).path in('','/') : continue
    st='pdf' if s=='pdf' else ('famous' if fam and s in('news','web','institutional','blog') else s)
    lim=3 if fam else 1
    if per.get(dm,0)>=lim or got.get(st,0)>=Q.get(st,0): continue
    lg=x['lang']
    if st!='pdf' and lc.get(lg,0)>=LQ.get(lg,12 if prev else 50): continue
    per[dm]=per.get(dm,0)+1; got[st]=got.get(st,0)+1
    if st!='pdf': lc[lg]=lc.get(lg,0)+1
    out.append({**x,'stratum':st})
json.dump(out,open(d+('/sample2.json' if prev else '/sample.json'),'w',encoding='utf8'),ensure_ascii=False,indent=0)
print(len(out),got,lc)
