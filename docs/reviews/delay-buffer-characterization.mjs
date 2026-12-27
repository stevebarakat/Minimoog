// Read-only characterization of the shipped delay processor; no corrected implementation.
import fs from 'node:fs';import vm from 'node:vm';
const code=fs.readFileSync('public/audio/audio-processors/delay-processor.js','utf8'),rows=[];
for(const rate of [44100,48000,96000])for(const seconds of [.001,.1,1,1.9,2]){
 let Processor;vm.runInNewContext(code,{AudioWorkletProcessor:class{},Float32Array,sampleRate:rate,registerProcessor:(_,p)=>Processor=p});
 const p=new Processor({}),params={delayTime:[seconds],feedback:[0],wetLevel:[1],dryLevel:[0],enabled:[1]};let first=null,nonfinite=0;
 for(let n=0;n<rate*3;n+=128){const input=new Float32Array(128),output=new Float32Array(128);if(n===0)input[0]=1;p.process([[input]],[[output]],params);for(let i=0;i<128;i++){if(!Number.isFinite(output[i]))nonfinite++;else if(first===null&&Math.abs(output[i])>.5)first=n+i;}}
 rows.push({rate,seconds,bufferFrames:p.bufferSize,firstEchoFrame:first,measuredSeconds:first===null?null:first/rate,nonfinite});
}
for(const [rate,seconds]of [[48000,2],[96000,1]]){
 let Processor;vm.runInNewContext(code,{AudioWorkletProcessor:class{},Float32Array,sampleRate:rate,registerProcessor:(_,p)=>Processor=p});const p=new Processor({}),params={delayTime:[.1],feedback:[0],wetLevel:[1],dryLevel:[0],enabled:[1]};for(let n=0;n<40064;n+=128)p.process([[new Float32Array(128)]],[[new Float32Array(128)]],params);params.delayTime=[seconds];let first=null;for(let n=0;n<rate*3;n+=128){const input=new Float32Array(128),out=new Float32Array(128);if(n===0)input[0]=1;p.process([[input]],[[out]],params);for(let i=0;i<128;i++)if(first===null&&out[i]>.5)first=n+i;}rows.push({rate,seconds,warmFrames:40064,firstEchoFrame:first,measuredSeconds:first/rate});
}
console.log(JSON.stringify(rows,null,2));if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(rows,null,2)+'\n');
