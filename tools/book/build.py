"""Run from the repository root. Rebuild after changing any project source."""
from chapters import *
from figures import capture
import tempfile,hashlib,fitz,os,sys
def pdf(src,out):
    subprocess.run(['soffice','-env:UserInstallation='+ (out/'profile').as_uri(),'--headless','--convert-to','pdf:writer_pdf_Export','--outdir',str(out),str(src)],check=True)
    return fitz.open(out/(src.stem+'.pdf'))
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def build(out):
    if '--reuse-figures' not in sys.argv:capture(out)
    target=Path('book')
    for i in range(1,14):
        b=Book();chapter(b,i,out);b.d.save(target/f'chapter-{i:02}.docx')
    pages={}
    for attempt in range(3):
        b=Book();cover(b,out,pages)
        for i in range(1,14):chapter(b,i,out)
        path=target/'project.docx';b.d.save(path)
        with pdf(path,out) as doc:
            heads=[n for level,name,n in doc.get_toc() if level==1 and 'פרק' in name]
            print('pages',len(doc),heads,flush=True)
            assert len(heads)==13,doc.get_toc()
            actual=dict(enumerate(heads,1))
        if actual==pages:break
        pages=actual
    else:raise ValueError('unstable contents')
    (target/'project.pdf').write_bytes((out/'project.pdf').read_bytes())
    files=[Path(s) for s in ['book/chapters.json','content/catalog.json','content/documents.json','content/products.json','assets/sheet-links.js']]
    for folder,pattern in [('content/documents','*.svg'),('content/products','*.jpg'),('שרטוטים','*.html'),('tools/book','*.py'),('book','*.docx'),('book','*.pdf')]:
        files.extend(sorted(Path(folder).glob(pattern)))
    (target/'manifest.json').write_text(json.dumps(dict(pages=pages,hashes={p.as_posix():digest(p) for p in files}),ensure_ascii=False,indent=2)+'\n')
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as td:build(Path(os.environ.get('BOOK_TMP',td)).resolve())
