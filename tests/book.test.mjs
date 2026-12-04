import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import {changedFiles} from '../tools/book/refresh.mjs';
const read = path => readFileSync(new URL('../'+path,import.meta.url));
const chapters=JSON.parse(read('book/chapters.json'));
const {hashes,pages}=JSON.parse(read('book/manifest.json'));
const ctx=vm.createContext({TextEncoder,TextDecoder,Uint8Array,Uint16Array,Uint32Array,Int32Array,ArrayBuffer,DataView});
vm.runInContext(String(read('assets/fflate/fflate.min.js')),ctx);
const xml = path => {
  const data=ctx.fflate.unzipSync(new Uint8Array(read(path)),{filter:f=>f.name==='word/document.xml'});
  return Buffer.from(data['word/document.xml']).toString();
};
test('the published book matches its inputs and all generated files',()=>{
  assert.deepEqual(changedFiles(),[],'Review changed project data and run node tools/book/refresh.mjs');
  for(const f of ['content/documents.json','content/products.json','book/chapters.json','book/project.docx','book/project.pdf'])assert.ok(hashes[f]);
  assert.equal(read('book/project.pdf').subarray(0,5).toString(),'%PDF-');
  assert.equal(readdirSync(new URL('../book/',import.meta.url)).length,17);
});
test('the full book and individual chapters have editable content and a blank public cover',()=>{
  const book=xml('book/project.docx');
  assert.equal(chapters.length,13);
  assert.match(book,/TOC /);assert.match(book,/<w:hyperlink /);
  assert.ok((book.match(/<m:oMath>/g)||[]).length>=15);
  assert.ok((book.match(/<w:tbl>/g)||[]).length>=15);
  for(const key of ['student1','student2','id1','id2','mentor']) {
    assert.ok(book.includes('w:val="'+key+'"'));
    assert.match(book.split('w:val="'+key+'"')[1].split('</w:sdt>')[0],/<w:t>_+<\/w:t>/);
  }
  for(const [i,[title]] of chapters.entries()){
    const file='book/chapter-'+String(i+1).padStart(2,'0')+'.docx';
    assert.ok(hashes[file] && pages[i+1]>0);
    assert.ok(book.includes(title) && xml(file).includes(title));
  }
  assert.match(xml('book/chapter-02.docx'),/<m:f>/);
  assert.match(xml('book/chapter-03.docx'),/L-WASH/);
});

test('wash lighting agrees with the room schedule, load table and editable book',()=>{
  const docs=JSON.parse(read('content/documents.json')).folders.flatMap(f=>f.docs);
  const page=Object.fromEntries(docs.flatMap(d=>d.pages.map(p=>[p.file,p.text])));
  const roomIndex=Number(((2*5+15)/(6*3.2)).toFixed(1));
  const utilization=.51+(roomIndex-1)/.5*(.58-.51);
  const lux=lm=>.8*utilization*lm/(5*15);
  const count=Math.ceil(500/lux(140*43));
  assert.equal(count,15);
  assert.equal(Math.ceil(500/lux(6000)),count);
  const mean=(count*lux(6020)).toFixed(1);
  assert.ok(page['wash-1.svg'].includes(mean+' lx'));
  assert.ok(page['wash-2.svg'].includes(mean+' לוקס'));
  assert.equal((String(read('content/documents/wash-2.svg')).match(/<circle /g)||[]).length,count);
  assert.ok(!page['wash-2.svg'].includes('645 W'));
  assert.ok(page['summary-1.svg'].includes(['חדר שטיפת כלים',75,'WT-60',count,count*43,500,mean].join('\n')));
  const model=JSON.parse(read('content/products.json')).products.find(p=>p.codes.includes('L-WASH'));
  assert.equal(model.qty,104+count);
  const kw=model.qty*.043;
  const row=page['table-2.svg'];
  assert.ok(row.includes('חדר שטיפת כלים | '+count+' יח׳ | DB-WASH'));
  assert.ok(row.includes([model.qty,'1φ','0.900','0.043',kw.toFixed(3),'1.00',kw.toFixed(3),(kw/.9).toFixed(3),(kw/.9).toFixed(3)].join('\n')));
  const P=9.1+6.8+3+count*.043;
  const tan=pf=>Math.tan(Math.acos(pf));
  const Q=15.9*tan(.98)+count*.043*tan(.9), S=Math.hypot(P,Q);
  assert.ok(page['table-6.svg'].includes([P.toFixed(3),'1.000',P.toFixed(3),Q.toFixed(3),S.toFixed(3),(1000*S/(400*Math.sqrt(3))).toFixed(1)].join('\n')));
  for(const file of ['book/chapter-02.docx','book/project.docx']){
    const body=xml(file);
    assert.ok(body.includes(mean) && body.includes('529.92') && body.includes('645'));
  }
});
