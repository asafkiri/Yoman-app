// Run before publishing. Regenerate the public files only if a book input changed.
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const root = new URL('../../', import.meta.url);
export function changedFiles() {
  const file = new URL('book/manifest.json',root);
  if (!existsSync(file)) return ['book/manifest.json'];
  const {hashes} = JSON.parse(readFileSync(file));
  return Object.keys(hashes).filter(path => {
    const url = new URL(path,root);
    return !existsSync(url) || createHash('sha256').update(readFileSync(url)).digest('hex') !== hashes[path];
  });
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const run = (command,args) => {
    const r=spawnSync(command,args,{cwd:root,stdio:'inherit'});
    if (r.error) throw r.error;
    if (r.status !== 0) process.exit(r.status || 1);
  };
  const changed=changedFiles();
  if (changed.length) {
    console.log('Rebuilding the book after changes to',changed);
    run(process.env.PYTHON || 'python3',['tools/book/build.py']);
  }
  run(process.execPath,['--test']);
}
