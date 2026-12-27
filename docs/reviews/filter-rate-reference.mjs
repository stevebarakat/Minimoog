import fs from 'node:fs';
export function referenceResponse(rate,cutoff,hz,resonance=0){
 const d=Array(6).fill(0),s=Array(3).fill(0);let di=0,doo=0,re=0,im=0;
 const fc=Math.min(cutoff/rate,.48),fcr=1.2*fc**3+.3*fc**2-.4*fc+.9988;
 const feedback=2*resonance*(-2.5*fc*fc+1.2*fc+.9968);
 const thermal=.000025,tune=(1-Math.exp(-2*Math.fround(3.14159265359)*fc*.5*fcr))/thermal;
 const pole=rate===44100?Math.fround(.995):Math.pow(Math.fround(.995),44100/rate);
 const sat=x=>{const a=Math.abs(x),p=a/(1+a),f=1/(1+2*p);return (x>0?1:.98)*Math.tanh(x)*(1+.015*p*f)+.008*x*p*f/(1+a)+.006*x*p*p*f+.004*x*p*f;};
 for(let n=0;n<rate*2;n++){
  const phase=2*Math.PI*hz*n/rate,input=.001*Math.sin(phase),dc=input-di+pole*doo;di=input;doo=dc;
  for(let k=0;k<2;k++){
   d[0]+=tune*(sat((dc-feedback*d[5])*thermal)-s[0]);
   d[1]+=tune*((s[0]=sat(d[0]*thermal))-s[1]);
   d[2]+=tune*((s[1]=sat(d[1]*thermal))-s[2]);
   d[3]+=tune*((s[2]=sat(d[2]*thermal))-sat(d[3]*thermal));
   d[5]=(d[3]+d[4])*.5;d[4]=d[3];
  }
  if(n>=rate){re+=d[5]*Math.cos(phase);im+=d[5]*Math.sin(phase);}
 }
 return {gainDb:20*Math.log10(2*Math.hypot(re,im)/rate/.001),phase:Math.atan2(re,im)};
}
export const referenceGain=(rate,cutoff,hz)=>referenceResponse(rate,cutoff,hz).gainDb;
if (process.argv[1]?.endsWith("filter-rate-reference.mjs")) {
const rows=[];
for(const cutoff of [50,100,1000,5000])for(const hz of [20,50,100,200,400,1000,2000,4000]){
 const ref=referenceGain(44100,cutoff,hz);if(ref<=-40)continue;
 for(const rate of [48000,96000]){const result=referenceGain(rate,cutoff,hz);rows.push({cutoff,hz,rate,referenceDb:ref,resultDb:result,differenceDb:result-ref});}
}
console.log(JSON.stringify(rows,null,2));fs.writeFileSync(process.argv[2] ?? '/tmp/filter-reference-results.json',JSON.stringify(rows,null,2));console.log('max',rows.reduce((a,b)=>Math.abs(b.differenceDb)>Math.abs(a.differenceDb)?b:a));

}
