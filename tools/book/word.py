"""Small RTL Word layout helpers. Equations are native Office Math via Pandoc."""
import re, subprocess, io, zipfile, functools, copy
from lxml import etree as ET
from docx import Document
from docx.shared import Mm, Pt, RGBColor
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH as Align
from docx.enum.table import WD_TABLE_ALIGNMENT,WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from PIL import Image
BLUE='193F60'
TEAL='00686C'
INK='182F40'
def el(tag,**attrs):
    e=OxmlElement('w:'+tag)
    for k,v in attrs.items():e.set(qn('w:'+k),str(v))
    return e

def fmt(p,rtl=True,align=None,gap=5):
    prop=p._p.get_or_add_pPr()
    if rtl:prop.insert(0,el('bidi'))
    p.alignment=align if align is not None else Align.LEFT
    f=p.paragraph_format;f.space_after=Pt(gap);f.space_before=Pt(0);f.line_spacing=1.12
    return p

def span(p,s,size=12,bold=False,color=INK,url=None):
    r=p.add_run(str(s));r.bold=bold;r.font.name='Arial';r.font.size=Pt(size);r.font.color.rgb=RGBColor.from_string(color)
    pr=r._r.get_or_add_rPr();pr.rFonts.set(qn('w:cs'),'Arial')
    pr.append(el('szCs',val=int(size*2)));pr.append(el('bCs',val=int(bold)))
    if url:
        r.underline=True;r.font.color.rgb=RGBColor.from_string('075C90')
        h=el('hyperlink');h.set(qn('r:id'),p.part.relate_to(url,RT.HYPERLINK,is_external=True))
        h.append(r._r);p._p.append(h)
    return r

def field(p,code,value):
    p.add_run()._r.append(el('fldChar',fldCharType='begin'))
    ins=el('instrText');ins.text=code;p.add_run()._r.append(ins)
    p.add_run()._r.append(el('fldChar',fldCharType='separate'))
    span(p,value,10);p.add_run()._r.append(el('fldChar',fldCharType='end'))

@functools.lru_cache(None)
def mathxml(tex):
    data=subprocess.check_output(['pandoc','-f','markdown','-t','docx'],input=('$'+tex+'$').encode())
    root=ET.fromstring(zipfile.ZipFile(io.BytesIO(data)).read('word/document.xml'))
    return next(root.iter(qn('m:oMath')))

class Book:
    def __init__(self):
        self.d=Document();self.first=True
        props=self.d.core_properties;props.author='';props.last_modified_by='';props.comments='';props.title='תכנון מערכת החשמל לאולם אירועים באשדוד'
        self.d.settings.element.append(el('updateFields',val='true'))
        self.layout(self.d.sections[0],False)
        sec=self.d.sections[0]
        p=fmt(sec.header.paragraphs[0]);span(p,'הנדסאי חשמל     /     אולם אירועים באשדוד                                     טיוטת עבודה',10,True,BLUE)
        p=fmt(sec.footer.paragraphs[0],False,Align.CENTER);field(p,'PAGE','1')
    def layout(self,s,wide):
        self.wide=wide
        s.orientation=WD_ORIENT.LANDSCAPE if wide else WD_ORIENT.PORTRAIT
        s.page_width=Mm(297 if wide else 210);s.page_height=Mm(210 if wide else 297)
        s.left_margin=s.right_margin=Mm(15 if wide else 19)
        s.top_margin=Mm(19);s.bottom_margin=Mm(18)
        s.header_distance=s.footer_distance=Mm(9)
    def para(self,s='',size=12,b=False,color=INK,center=False,rtl=True,url=None,gap=6,style=None):
        p=fmt(self.d.add_paragraph(style=style),rtl,Align.CENTER if center else None,gap)
        if s:span(p,s,size,b,color,url)
        return p
    def start(self,title,wide=False,chapter=0):
        switch=wide!=self.wide and not self.first
        if self.first:self.layout(self.d.sections[0],wide)
        elif switch:
            self.layout(self.d.add_section(WD_SECTION.NEW_PAGE),wide)
            prev=self.d.paragraphs[-1].paragraph_format;prev.line_spacing=Pt(1);prev.space_after=Pt(0)
        p=self.para(title,20 if chapter else 17,True,BLUE,gap=10,style='Heading 1' if chapter else 'Heading 2')
        p.paragraph_format.page_break_before=not (self.first or switch)
        if chapter:
            p._p.insert(1,el('bookmarkStart',id=chapter,name='chapter'+str(chapter)))
            p._p.append(el('bookmarkEnd',id=chapter))
        self.first=False
    def sub(self,s):
        p=self.para(s,14,True,TEAL,gap=4,style='Heading 3');p.paragraph_format.space_before=Pt(8)
    def note(self,s):self.para(s,11,True,BLUE,gap=8)
    def eq(self,tex):
        for line in tex.split(r'\qquad'):
            p=self.para(rtl=False,center=True,gap=7);p._p.append(copy.deepcopy(mathxml(line.strip())))
    def pic(self,path,width,crop=None):
        im=Image.open(path)
        if crop:im=im.crop(tuple(round(x*im.width/595.28) for x in crop))
        buf=io.BytesIO();im.save(buf,'PNG');buf.seek(0)
        self.para(center=True,rtl=False,gap=4).add_run().add_picture(buf,width=Mm(width))
    def table(self,heads,rows,widths,size=10,space=3):
        t=self.d.add_table(rows=0,cols=len(widths));t.autofit=False;t.alignment=WD_TABLE_ALIGNMENT.CENTER
        pr=t._tbl.tblPr;pr.insert(0,el('bidiVisual'))
        for c,w in zip(t.columns,widths):c.width=Mm(w)
        for i,row in enumerate([heads]+list(rows)):
            assert len(row)==len(widths),row
            tr=t.add_row();rp=tr._tr.get_or_add_trPr();rp.append(el('cantSplit'))
            if not i:rp.append(el('tblHeader'))
            for j,(cell,v,w) in enumerate(zip(tr.cells,row,widths)):
                cell.width=Mm(w);cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
                cell._tc.get_or_add_tcPr().append(el('shd',fill=BLUE if not i else ('EDF3F6' if i%2 else 'F9FAFB')))
                txt,url=v if isinstance(v,tuple) else (str(v),None)
                rtl=bool(re.search('[א-ת]',txt))
                p=fmt(cell.paragraphs[0],rtl,Align.CENTER if not i or w<32 else None,space)
                p.paragraph_format.space_before=Pt(space);p.paragraph_format.line_spacing=1.0
                span(p,txt,size,not i,'FFFFFF' if not i else INK,url)
        self.para(gap=0).paragraph_format.line_spacing=Pt(4)
        return t
