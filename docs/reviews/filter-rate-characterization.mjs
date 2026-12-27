import {instantiateFilter,readFilterBinary} from '../../scripts/filter-test-helpers.mjs';
const bin=await readFilterBinary(),rows=[];
for(const rate of [44100,48000,96000])for(const hz of [400,1000,4000]){
 const {exports:e,input,output}=await instantiateFilter(bin);e.setCutoff(1000);e.setResonance(0);
 let re=0,im=0,count=0;const blocks=Math.ceil(2*rate/128);
 for(let b=0;b<blocks;b++){for(let i=0;i<128;i++)input[i]=.001*Math.sin(2*Math.PI*hz*(b*128+i)/rate);e.filter();if(b>=Math.ceil(rate/128))for(let i=0;i<128;i++){const phase=2*Math.PI*hz*(b*128+i)/rate;re+=output[i]*Math.cos(phase);im+=output[i]*Math.sin(phase);count++;}}
 rows.push({rate,hz,gainDb:20*Math.log10(2*Math.hypot(re,im)/count/.001)});
}
console.log(JSON.stringify({scope:'Existing shipped WASM rendered in Node; caller synthesizes actual-rate input. Not native AudioContext or corrected DSP.',rows},null,2));
for(const rate of [44100,48000,96000])console.log(rate,{fc1000:1000/rate,clampHz:.48*rate,dcHz:-rate*Math.log(.995)/(2*Math.PI),blockSmoothTau:-128/(rate*Math.log(.9)),proposedDC:Math.pow(.995,44100/rate),proposedSmooth:1-Math.pow(.9,44100/rate)});
