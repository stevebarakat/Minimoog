import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'minimoog-filter-mutations-'));
const source=await fs.readFile(new URL('../public/audio/moog-filters/huovilainen/huovilainenFilterKernel.c',import.meta.url),'utf8');
const run=(command,args,env={})=>spawnSync(command,args,{cwd:root,env:{...process.env,...env},encoding:'utf8',maxBuffer:8*1024*1024});
const rows=[];
function record(name,result){
 const log=result.stdout+result.stderr;
 assert.equal(result.status,1,`${name}: expected rejected mutation`);
 assert.ok(!/TypeError|ReferenceError|LinkError|SyntaxError/.test(log),`${name}: fixture exception`);
 assert.match(log,/AssertionError/);
 const failures=Number(log.match(/ℹ fail (\d+)/)?.[1]);assert.ok(failures>0);
 rows.push({name,assertionFailures:failures,fixtureExceptions:0});
 return fs.writeFile(path.join(scratch,`${name}.log`),log);
}
for(const [name,before,after]of[
 ['cancel-on-modulation','modEnabled = enabled != 0.0f && isfinite(enabled);','modEnabled = enabled != 0.0f && isfinite(enabled); phase = 0; contourValue = 0;'],
 ['ignore-modulation-during-contour','if (modEnabled && modWheel > 0.0f)','if (modEnabled && modWheel > 0.0f && phase == 0)'],
 ['freeze-release','    phase = 4;','    phase = 0;'],
 ['attack-decay-jump','phase = 2; segmentFrom = 1.0f; duration = decayTime;','phase = 2; segmentFrom = sustain; contourValue = sustain; duration = decayTime;'],
]){
 assert.ok(source.includes(before),`Missing mutation site ${name}`);
 const c=path.join(scratch,`${name}.c`),binary=path.join(scratch,`${name}.wasm`);
 await fs.writeFile(c,source.replace(before,after));
 const build=run(process.env.EMCC??'emcc',['-O3','-sSIDE_MODULE=1',c,'-o',binary]);assert.equal(build.status,0,build.stderr);
 await record(name,run(process.execPath,['--test','scripts/filter-composition.check.mjs'],{COMPOSER_BINARY:binary}));
}
const checks=await fs.readFile(new URL('./filter-composition.check.mjs',import.meta.url),'utf8');
const clock=checks.replace("from './filter-test-helpers.mjs'",`from '${new URL('./filter-test-helpers.mjs',import.meta.url).href}'`).replace("vm.runInContext(await fs.readFile(`${filterDirectory}/${filename}`,'utf8'),context);","vm.runInContext((await fs.readFile(`${filterDirectory}/${filename}`,'utf8')).replaceAll('this.frameCount / sampleRate','this.frameCount / 44100'),context);");
assert.notEqual(clock,checks);const clockFile=path.join(scratch,'old-clock.check.mjs');await fs.writeFile(clockFile,clock);
await record('old-clock',run(process.execPath,['--test','--test-name-pattern=real processor clock',clockFile]));
const old=spawnSync('git',['show','347d7e6:public/audio/moog-filters/huovilainen/huovilainenFilterKernel.wasm'],{cwd:root});assert.equal(old.status,0);
const historical=path.join(scratch,'historical.wasm');await fs.writeFile(historical,old.stdout);
await record('historical-347d7e6',run(process.execPath,['--test','--test-name-pattern=rendered contour|historical rendered release','scripts/filter-composition.check.mjs'],{COMPOSER_BINARY:historical}));
const evidence={scratch,results:rows};console.log(JSON.stringify(evidence,null,2));
if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(evidence,null,2)+'\n');
