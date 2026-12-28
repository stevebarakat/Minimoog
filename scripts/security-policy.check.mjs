import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

// Node and Vite read this same hosting authority. Apache is a generated adapter.
const hosting=JSON.parse(fs.readFileSync('vercel.json','utf8'));
const entries=hosting.headers.flatMap(rule=>rule.headers);
const block='# BEGIN GENERATED SECURITY HEADERS\n# Authority: vercel.json; regenerate with npm run sync:security.\n'+entries.map(({key,value})=>`Header always set ${key} "${value}"`).join('\n')+'\n# END GENERATED SECURITY HEADERS';
const apache=fs.readFileSync('.htaccess','utf8');
if(process.argv.includes('--write')){
 const end=apache.indexOf('# Force HTTPS');assert.ok(end>=0);
 fs.writeFileSync('.htaccess',block+'\n\n'+apache.slice(end));
}
const csp=entries.filter(h=>h.key.toLowerCase()==='content-security-policy');
test('one production CSP restricts framing and permits only Wasm evaluation',()=>{
 assert.equal(csp.length,1);const directives=new Map(csp[0].value.split(';').filter(s=>s.trim()).map(s=>{const[name,...values]=s.trim().split(/\s+/);return[name,values];}));
 assert.deepEqual(directives.get('frame-ancestors'),["'none'"]);
 assert.ok(directives.get('script-src').includes("'wasm-unsafe-eval'"));
 assert.ok(!directives.get('script-src').includes("'unsafe-eval'"));assert.ok(!directives.get('script-src').includes("'unsafe-inline'"));
 assert.deepEqual(directives.get('worker-src'),["'self'"]);assert.deepEqual(directives.get('manifest-src'),["'self'"]);
 assert.ok(!directives.get('connect-src').some(s=>s==='ws:'||s==='wss:'));
 assert.ok(!entries.find(h=>h.key==='Permissions-Policy').value.match(/(?:microphone|midi)=\(\)/));
});
test('Apache generated headers match the hosting authority without a second CSP',()=>{
 const actual=fs.readFileSync('.htaccess','utf8');assert.ok(actual.startsWith(block));
 assert.equal((actual.match(/Header .*Content-Security-Policy/g)||[]).length,1);
});
test('source HTML contains no conflicting CSP meta or nonce scaffold',()=>{
 const html=fs.readFileSync('index.html','utf8');assert.doesNotMatch(html,/http-equiv\s*=\s*["']Content-Security-Policy/i);assert.doesNotMatch(html,/\snonce=/i);
});

test('Vite preview uses the authoritative HTTP headers; development grants only HMR/HTTP allowances',async()=>{
 const {loadConfigFromFile}=await import('vite');
 const {config}=await loadConfigFromFile({command:'build',mode:'production'},'vite.config.ts');
 const plugin=config.plugins.find(p=>p.name==='vite-security-plugin');assert.ok(plugin);assert.equal(plugin.transformIndexHtml,undefined);
 const collect=hook=>{const headers=new Map();let next=0;hook({middlewares:{use:fn=>fn({}, {setHeader:(k,v)=>headers.set(k,v)},()=>next++)}});assert.equal(next,1);return headers;};
 const prod=collect(plugin.configurePreviewServer),dev=collect(plugin.configureServer);
 assert.equal(prod.get('Content-Security-Policy'),csp[0].value);
 assert.ok(!dev.get('Content-Security-Policy').split("style-src")[0].includes("'unsafe-inline'"));assert.ok(dev.get('Content-Security-Policy').includes('ws: wss:'));
 assert.ok(!dev.get('Content-Security-Policy').includes("'unsafe-eval'"));assert.ok(!dev.get('Content-Security-Policy').includes('upgrade-insecure-requests'));
 const assets=config.build.rollupOptions.output.assetFileNames;
 assert.equal(assets({names:[],name:undefined}),'assets/[name]-[hash].asset');
 assert.equal(assets({names:['main.css']}),'css/[name]-[hash].css');
 assert.equal(assets({names:['icon.png']}),'images/[name]-[hash].png');
});
