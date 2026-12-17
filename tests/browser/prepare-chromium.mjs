// Linux-only local harness helper. Reuses bundled runtime libraries; no network/system install.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {brotliDecompressSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
export function prepareChromiumLibraries() {
  if(process.platform!=='linux') return;
  const require=createRequire(new URL('../../.dev/browser/package.json',import.meta.url));
  const entry=require.resolve('@sparticuz/chromium');
  let directory=path.dirname(entry);
  while(!existsSync(path.join(directory,'bin','al2023.tar.br'))) {
    const parent=path.dirname(directory);if(parent===directory)throw new Error('Bundled Chromium runtime not found');directory=parent;
  }
  const dest=fileURLToPath(new URL('../../.dev/browser-libs/',import.meta.url));
  if(!existsSync(path.join(dest,'lib','libnspr4.so'))) {
    mkdirSync(dest,{recursive:true});const tar=path.join(dest,'runtime.tar');
    writeFileSync(tar,brotliDecompressSync(readFileSync(path.join(directory,'bin','al2023.tar.br'))));
    execFileSync('tar',['xf',tar,'-C',dest]);
  }
  process.env.LD_LIBRARY_PATH=path.join(dest,'lib')+(process.env.LD_LIBRARY_PATH?':'+process.env.LD_LIBRARY_PATH:'');
}
