import json,sys,re,concurrent.futures as cf
import pymupdf
sys.stdout.reconfigure(encoding='utf8'); D=sys.argv[1]; pymupdf.TOOLS.mupdf_display_errors(False)
idx=[o for o in json.load(open(D+'/index.json',encoding='utf8')) if o['stratum']=='pdf' and o.get('status')==200]
n=0
for o in sorted(idx,key=lambda o:o['id']):
  p=f"{D}/pdf/{o['id']}.pdf"
  try:
    if open(p,'rb').read(5)!=b'%PDF-': continue
    d=pymupdf.open(p)
    if d.needs_pass: print('#',o['id'],'ENCRYPTED'); continue
    def lines(i): return [re.sub(r'\s+',' ',l).strip() for l in d[i].get_text().split('\n') if l.strip()]
    L=lines(0); L2=lines(1) if len(d)>1 else []; last=lines(len(d)-1) if len(d)>2 else []
    txt=' '.join(' '.join(lines(i)) for i in range(min(6,len(d))))
    hits=[m.group(0) for m in re.finditer(r'.{0,25}(?:10\.\d{4,9}/[^\s]+|ISBN[^,;]{0,25}|ISSN.{0,12}|[Pp]ublished.{0,45}|©.{0,45}|arXiv:\S+)',txt+' '+' '.join(last))][:5]
    c=o['cite']; print(f"#{o['id']} {o['lang']} {len(d)}p {o['url'].split('//')[1][:60]}"); n+=1
    print(f" C {c['title'][:80]}|{';'.join(c['authors'])[:50]}|{c['date'][:16]}|{(c['publisher'] or c['site'])[:35]}")
    print(f" I {str((d.metadata.get('title') or ''))[:50]}|{str(d.metadata.get('author') or '')[:30]}|{(d.metadata.get('creationDate') or '')[2:10]}")
    print(' 1 '+' / '.join(l[:75] for l in L[:13])[:480] if L else ' 1 [NO TEXT]')
    if L2 and len(' '.join(L))<250: print(' 2 '+' / '.join(l[:70] for l in L2[:9])[:260])
    if hits: print(' H '+' // '.join(h[:75] for h in hits)[:260])
  except Exception as e: print('#',o['id'],'ERR',str(e)[:60])
print(n)
