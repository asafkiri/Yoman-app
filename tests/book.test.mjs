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
