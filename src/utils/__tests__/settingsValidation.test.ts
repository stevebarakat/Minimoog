import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_SYNTH_STATE, DEFAULT_PRESET_ID } from "@/config/constants";
import { presets, getPresetById } from "@/data/presets";
import { convertPresetToStoreFormat } from "../presetConversionUtils";
import { SETTINGS_FIELDS, validatePersistedSettings } from "../settingsContract";
import { numberInRange, parseCompleteNumber } from "../settingsPrimitives";
import { createInitialState } from "@/store/initialState";
import { loadSynthSettings } from "@/utils";
import { saveStateToURL } from "../urlUtils";
import { createVolumeRange } from "@/types/branded";
const storage = await vi.importActual<typeof import("../typedStorage")>("../typedStorage");
const originalDescriptor=Object.getOwnPropertyDescriptor(window,"localStorage")!;
let data: Map<string,string>;
beforeEach(()=>{data=new Map();vi.mocked(localStorage.clear).mockImplementation(()=>data.clear());vi.mocked(localStorage.getItem).mockImplementation(key=>data.get(key)??null);vi.mocked(localStorage.setItem).mockImplementation((key,value)=>{data.set(key,value);});vi.mocked(localStorage.removeItem).mockImplementation(key=>{data.delete(key);});vi.mocked(localStorage.setItem).mockClear();});
afterEach(()=>{Object.defineProperty(window,"localStorage",originalDescriptor);vi.mocked(localStorage.getItem).mockReset();vi.mocked(localStorage.setItem).mockReset();vi.mocked(localStorage.removeItem).mockReset();});
const snapshots={canonical:DEFAULT_SYNTH_STATE,startup:convertPresetToStoreFormat(getPresetById(DEFAULT_PRESET_ID!)!),factory:presets.map(p=>({id:p.id,state:convertPresetToStoreFormat(p),url:saveStateToURL({...DEFAULT_SYNTH_STATE,...convertPresetToStoreFormat(p)}).replace(/&v=1$/,"")}))};
const fixturePath="src/utils/__tests__/fixtures/settings-baseline.json";
if(process.env.FREEZE_SETTINGS_FIXTURES==="1")writeFileSync(fixturePath,JSON.stringify(snapshots,null,2)+"\n");
describe("persisted settings boundary",()=>{
 it("freezes canonical/startup/factory defaults and validates complete factory patches unchanged",()=>{
  const {developmentStarter, ...frozen}=JSON.parse(readFileSync(fixturePath,"utf8"));void developmentStarter;expect(snapshots).toEqual(frozen);
  for(const p of presets){const input={...DEFAULT_SYNTH_STATE,...convertPresetToStoreFormat(p)};expect(validatePersistedSettings(input).settings).toEqual(input);}
 });
 it("integrates repaired records into safe runtime initialization",()=>{
  vi.mocked(loadSynthSettings).mockImplementation(storage.loadSynthSettings);
  try{data.set("minimoog:synth-settings",JSON.stringify({audioContext:{context:{}},activeKeys:"C4",options:{tooltips:false},mixer:null}));const state=createInitialState();expect(state.audioContext).toEqual({isReady:false,error:null,context:null});expect(state.activeKeys).toBeNull();expect(state.mixer).toEqual(DEFAULT_SYNTH_STATE.mixer);expect(state.options).not.toEqual({tooltips:false});}
  finally{vi.mocked(loadSynthSettings).mockReturnValue(null);}
 });
 it("repairs invalid values at every leaf and rejects prototype keys",()=>{
  for(const path of Object.keys(SETTINGS_FIELDS))for(const bad of [null,undefined,Infinity,{},[],"not-a-valid-value"]){const input:Record<string,unknown>=structuredClone(DEFAULT_SYNTH_STATE);const keys=path.split(".");let parent=input;for(const k of keys.slice(0,-1))parent=parent[k] as Record<string,unknown>;parent[keys[keys.length-1]]=bad;expect(validatePersistedSettings(input).settings).toEqual(DEFAULT_SYNTH_STATE);}
  expect(validatePersistedSettings(JSON.parse('{"__proto__":{"polluted":true}}')).settings).toEqual(DEFAULT_SYNTH_STATE);expect({}).not.toHaveProperty("polluted");
 });
 it("has a descriptor for every canonical leaf",()=>{const paths:string[]=[];function visit(x:unknown,path:string){if(x&&typeof x==="object")for(const[k,v]of Object.entries(x))visit(v,path?path+"."+k:k);else paths.push(path);}visit(DEFAULT_SYNTH_STATE,"");expect(Object.keys(SETTINGS_FIELDS).sort()).toEqual(paths.sort());});
 it.each([{},null,[],true,2,"bad",{mixer:null},{mixer:{external:null}},{oscillator1:[]},{delay:{time:50}}])("repairs malformed shapes %j",input=>{const r=validatePersistedSettings(input);expect(r.repaired).toBe(true);expect(r.settings).toEqual(DEFAULT_SYNTH_STATE);});
 it("strips runtime keys even from a complete valid patch",()=>{const r=validatePersistedSettings({...DEFAULT_SYNTH_STATE,audioContext:{context:{}},activeKeys:"C4",options:{tooltips:false}});expect(r.settings).not.toHaveProperty("audioContext");expect(r.settings).not.toHaveProperty("activeKeys");expect(r.settings).not.toHaveProperty("options");});
 it("preserves siblings, zero/false/fractions and strips runtime/unknown keys",()=>{
  const input={...DEFAULT_SYNTH_STATE,mainVolume:0,effectsEnabled:false,delay:{enabled:false,time:2.25,mix:null,feedback:0},audioContext:{context:{}},activeKeys:"C4",unknown:12};const r=validatePersistedSettings(input);
  expect(r.settings.delay).toEqual({enabled:false,time:2.25,mix:DEFAULT_SYNTH_STATE.delay.mix,feedback:0});expect(r.settings.mainVolume).toBe(0);expect(r.settings.effectsEnabled).toBe(false);expect(r.settings).not.toHaveProperty("audioContext");expect(r.settings).not.toHaveProperty("activeKeys");expect(r.settings).not.toHaveProperty("unknown");
 });
 it.each([-12,-9,-8,0,8,9,12])("preserves supported legacy oscillator tuning %s",frequency=>{expect(validatePersistedSettings({...DEFAULT_SYNTH_STATE,oscillator3:{...DEFAULT_SYNTH_STATE.oscillator3,frequency}}).settings.oscillator3.frequency).toBe(frequency);});
 it.each([null,NaN,Infinity,-Infinity,"5",true,{},-13,13,1e300])("repairs invalid tuning %j",frequency=>{expect(validatePersistedSettings({...DEFAULT_SYNTH_STATE,oscillator3:{...DEFAULT_SYNTH_STATE.oscillator3,frequency}}).settings.oscillator3.frequency).toBe(0);});
 it("repairs null volume and saves canonical data once across reload reads",()=>{
  data.set("minimoog:synth-settings",JSON.stringify({...DEFAULT_SYNTH_STATE,oscillator1:{...DEFAULT_SYNTH_STATE.oscillator1,volume:null},mixer:{...DEFAULT_SYNTH_STATE.mixer,external:{enabled:true,volume:0}}}));
  const a=storage.loadSynthSettings();expect(a?.oscillator1.volume).toBe(DEFAULT_SYNTH_STATE.oscillator1.volume);expect(a?.mixer.external).toEqual({enabled:false,volume:0});expect(storage.loadSynthSettings()).toEqual(a);expect(localStorage.setItem).toHaveBeenCalledTimes(1);
 });
 it.each(["external consent", "unknown field"])("persists a %s-only repair exactly once",kind=>{
  const input=structuredClone(DEFAULT_SYNTH_STATE) as Record<string,unknown>;
  if(kind==="external consent") input.mixer={...DEFAULT_SYNTH_STATE.mixer,external:{...DEFAULT_SYNTH_STATE.mixer.external,enabled:true}};
  else input.unknown="stripped";
  data.set("minimoog:synth-settings",JSON.stringify(input));
  expect(storage.loadSynthSettings()).toEqual(DEFAULT_SYNTH_STATE);
  expect(JSON.parse(data.get("minimoog:synth-settings")!)).toEqual(DEFAULT_SYNTH_STATE);
  expect(localStorage.setItem).toHaveBeenCalledTimes(1);
  expect(storage.loadSynthSettings()).toEqual(DEFAULT_SYNTH_STATE);
  expect(localStorage.setItem).toHaveBeenCalledTimes(1);
 });
 it("contains malformed JSON and missing records with distinct startup policy",()=>{expect(storage.loadSynthSettings()).toBeNull();data.set("minimoog:synth-settings","{}");expect(storage.loadSynthSettings()).toEqual(DEFAULT_SYNTH_STATE);data.set("minimoog:synth-settings","{invalid");expect(storage.loadSynthSettings()).toEqual(DEFAULT_SYNTH_STATE);expect(JSON.parse(data.get("minimoog:synth-settings")!)).toEqual(DEFAULT_SYNTH_STATE);});
 it("does not rewrite valid bare records even with different key order",()=>{data.set("minimoog:synth-settings",JSON.stringify(Object.fromEntries(Object.entries(DEFAULT_SYNTH_STATE).reverse())));expect(storage.loadSynthSettings()).toEqual(DEFAULT_SYNTH_STATE);expect(localStorage.setItem).not.toHaveBeenCalled();});
 it("contains denied reads/writes and getter access",()=>{
  vi.mocked(localStorage.getItem).mockImplementation(()=>{throw Error("denied");});expect(storage.loadSynthSettings()).toBeNull();
  vi.mocked(localStorage.getItem).mockReturnValue("{}");vi.mocked(localStorage.setItem).mockImplementation(()=>{throw Error("denied");});expect(storage.loadSynthSettings()).toEqual(DEFAULT_SYNTH_STATE);
  Object.defineProperty(window,"localStorage",{configurable:true,get(){throw Error("denied");}});expect(storage.loadSynthSettings()).toBeNull();expect(storage.loadUserSettings()).toBeTruthy();
 });
 it("resets only patch and identity, preserves other records and contains denial",()=>{
  for(const k of ["minimoog:synth-settings","lastLoadedPresetId","minimoog:options","minimoog:effects-open"])data.set(k,"value");expect(storage.resetSynthSettings()).toBe(true);expect([...data.keys()]).toEqual(["minimoog:options","minimoog:effects-open"]);vi.mocked(localStorage.removeItem).mockImplementation(()=>{throw Error("denied");});expect(storage.resetSynthSettings()).toBe(false);
 });
 it.each([NaN,Infinity,-Infinity])("brands reject non-finite %j without weakening zero",value=>{expect(()=>createVolumeRange(value)).toThrow();expect(createVolumeRange(0)).toBe(0);});
 it.each(["5junk","NaN","Infinity","","0x10"])("complete numeric parsing rejects %s",value=>expect(parseCompleteNumber(value)).toBeUndefined());
 it("primitive preserves zero and fractions without JSON coercion",()=>{expect(numberInRange("0",[0,10])).toBe(false);expect(numberInRange(false,[0,10])).toBe(false);expect(parseCompleteNumber("-.25e1")).toBe(-2.5);expect(parseCompleteNumber("0")).toBe(0);});
});

it("freezes the development starter separately from production factories",async()=>{
 const previous=process.env.NODE_ENV;process.env.NODE_ENV="development";vi.resetModules();
 try{const {presets:development}=await import("@/data/presets");const starter=development.find(p=>p.id==="starter-preset");expect(starter).toBeDefined();const state=convertPresetToStoreFormat(starter!);const frozen=JSON.parse(readFileSync(fixturePath,"utf8"));if(process.env.FREEZE_SETTINGS_FIXTURES==="1"){frozen.developmentStarter=state;writeFileSync(fixturePath,JSON.stringify(frozen,null,2)+"\n");}expect(state).toEqual(frozen.developmentStarter);expect(validatePersistedSettings({...DEFAULT_SYNTH_STATE,...state}).settings).toEqual({...DEFAULT_SYNTH_STATE,...state});}
 finally{process.env.NODE_ENV=previous;vi.resetModules();}
});
