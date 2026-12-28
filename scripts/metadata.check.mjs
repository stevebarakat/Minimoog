import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
const root=process.argv.includes('--source')?'public':'dist';
const html=fs.readFileSync(root==='dist'?'dist/index.html':'index.html','utf8');
const document=new JSDOM(html).window.document;
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
function dimensions(file){const b=fs.readFileSync(file);
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {width:b.readUInt32BE(16),height:b.readUInt32BE(20),type:'image/png'};
 assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,12),'WEBP');
 const kind=b.toString('ascii',12,16);if(kind==='VP8X')return {width:1+b.readUIntLE(24,3),height:1+b.readUIntLE(27,3),type:'image/webp'};
 assert.equal(kind,'VP8 ');assert.equal(b.toString('hex',23,26),'9d012a');return {width:b.readUInt16LE(26)&0x3fff,height:b.readUInt16LE(28)&0x3fff,type:'image/webp'};
}
test('canonical/social URLs are absolute production URLs',()=>{
 assert.equal(document.querySelector('link[rel="canonical"]').href,'https://www.minimoog.app/');
 assert.equal(document.querySelector('meta[property="og:url"]').content,'https://www.minimoog.app/');
 for(const selector of ['meta[property="og:image"]','meta[name="twitter:image"]'])assert.equal(document.querySelector(selector).content,'https://www.minimoog.app/images/minimoog-screenshot.webp');
 assert.equal(document.querySelector('link[rel="manifest"]').getAttribute('href'),'/manifest.json');
});
test('all declared icon/screenshot sizes and MIME types match actual bytes',()=>{
 for(const image of [...manifest.icons,...manifest.screenshots]){
  const actual=dimensions(path.join(root,image.src));assert.equal(image.sizes,`${actual.width}x${actual.height}`);assert.equal(image.type,actual.type);
 }
 assert.ok(manifest.icons.some(i=>{const d=dimensions(path.join(root,i.src));return d.width>=512&&d.height>=512;}));
});
test('offline/install identity remains rooted, obsolete shortcut gone, noscript useful',()=>{
 assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone');assert.equal(manifest.name,'Model D Synthesizer');
 assert.equal(manifest.icons[0].purpose,'any maskable');
 assert.ok(!manifest.shortcuts);assert.match(document.querySelector('noscript').textContent,/JavaScript.*Web Audio/);assert.match(document.querySelector('noscript').textContent,/reload/);
 assert.equal(document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').length,0);
});
