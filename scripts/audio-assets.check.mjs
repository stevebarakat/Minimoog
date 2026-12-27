import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const dist = new URL("../dist/", import.meta.url);
const origin = "https://www.minimoog.app";
const source = await readFile(new URL("sw.js", dist), "utf8");
const build = vm.runInNewContext(source + "\nBUILD", { self: { addEventListener() {} } });
const keyOf = (request) => new URL(request.url ?? request, origin).href;

async function worker({ network = true, failPath, initial = {}, workerSource = source } = {}) {
  const listeners = {};
  const caches = new Map(Object.entries(initial).map(([key, entries]) => [key, new Map(entries)]));
  const fetch = async (request) => {
    const url = new URL(keyOf(request));
    if (!network || url.pathname === failPath) throw new TypeError("offline or failed download");
    const bytes = await readFile(new URL(url.pathname.slice(1), dist));
    if (request.integrity) {
      assert.equal(request.integrity, `sha256-${createHash("sha256").update(bytes).digest("base64")}`);
    }
    return new Response(bytes);
  };
  const storage = {
    keys: async () => [...caches.keys()],
    delete: async (key) => caches.delete(key),
    open: async (name) => {
      if (!caches.has(name)) caches.set(name, new Map());
      const cache = caches.get(name);
      return {
        match: async (request) => cache.get(keyOf(request))?.clone(),
        put: async (request, response) => { cache.set(keyOf(request), response); },
        addAll: async (requests) => {
          const responses = await Promise.all(requests.map(fetch));
          requests.forEach((request, index) => cache.set(keyOf(request), responses[index]));
        },
      };
    },
  };
  const self = {
    location: new URL(origin),
    clients: { claim: async () => { self.claimed = true; } },
    skipWaiting: () => { self.skippedWaiting = true; },
    addEventListener: (type, listener) => { listeners[type] = listener; },
  };
  class WorkerRequest extends Request {
    constructor(url, options) { super(new URL(url, origin), options); }
  }
  vm.runInNewContext(workerSource, { self, location: self.location, caches: storage, Request: WorkerRequest, URL, fetch });
  async function dispatch(type, extra = {}) {
    let pending;
    listeners[type]?.({ ...extra, waitUntil: (p) => { pending = p; }, respondWith: (p) => { pending = p; } });
    return pending;
  }
  return { caches, self, dispatch };
}

test("the build precaches every shipped file and all content-versioned audio URLs with correct integrity", async () => {
  assert.ok(!build.precache.some(({ url }) => url.includes("/huovilainen-worklet-processor-optimized.js")), "Old filename must not be in the release manifest");
  assert.ok(build.precache.some(({ url }) => url.includes("/huovilainen-worklet-processor.js?v=")), "Retained processor must be versioned and cached");
  assert.ok(build.precache.every(({ url }) => !url.split("/").includes(".DS_Store")), "Finder metadata must not be precached");
  const runtime = await worker();
  await runtime.dispatch("install"); // Actually read and verify every entry, not just its name.
  const entries = runtime.caches.get(`minimoog-release-${build.version}`);
  assert.ok(entries.has(origin + "/index.html"));
  assert.ok([...entries.keys()].some((url) => url.includes(".wasm?v=")));
  const bundleFiles = await readdir(new URL("js/", dist));
  const bundle = (await Promise.all(bundleFiles.filter((name) => name.endsWith(".js")).map((name) => readFile(new URL(`js/${name}`, dist), "utf8")))).join("\n");
  for (const entry of build.precache.filter(({ url }) => url.includes("?v="))) {
    assert.ok(bundle.includes(entry.url.split("?v=")[1]));
    assert.ok(bundle.includes(entry.integrity));
  }
  assert.equal(runtime.self.skippedWaiting, undefined);
});

test("a failed install rejects and preserves the previous working release", async () => {
  const runtime = await worker({ failPath: "/audio/impulse-responses/impulse-response.wav", initial: { "minimoog-release-old": [] } });
  await assert.rejects(runtime.dispatch("install"));
  assert.deepEqual([...runtime.caches.keys()], ["minimoog-release-old"]);
});

test("activation removes legacy caches, keeps the previous release and leaves other apps alone", async () => {
  const runtime = await worker({ initial: {
    "minimoog-static-v1": [], "minimoog-audio-v1": [], "minimoog-v1": [],
    "minimoog-release-older": [], "minimoog-release-previous": [], "another-app": [],
  } });
  await runtime.dispatch("install");
  await runtime.dispatch("activate");
  assert.deepEqual([...runtime.caches.keys()], ["minimoog-release-previous", "another-app", `minimoog-release-${build.version}`]);
  assert.equal(runtime.self.claimed, true);
});

test("offline navigation with shared settings and versioned audio use the saved release", async () => {
  const online = await worker();
  await online.dispatch("install");
  const offline = await worker({ network: false, initial: Object.fromEntries(online.caches) });
  const page = await offline.dispatch("fetch", { request: { url: origin + "/?preset=shared", mode: "navigate", method: "GET" } });
  assert.match(await page.text(), /<html/);
  for (const entry of build.precache.filter(({ url }) => url.includes("?v="))) {
    const response = await offline.dispatch("fetch", { request: { url: origin + entry.url, method: "GET" } });
    assert.equal(response.status, 200);
  }
});

test("only explicit acceptance skips waiting; external and unknown requests are untouched", async () => {
  const runtime = await worker();
  await runtime.dispatch("message", { data: { type: "UNRELATED" } });
  assert.equal(runtime.self.skippedWaiting, undefined);
  await runtime.dispatch("message", { data: { type: "ACTIVATE_UPDATE" } });
  assert.equal(runtime.self.skippedWaiting, true);
  for (const url of ["https://example.com/analytics", origin + "/api/test", origin + "/sw.js"]) {
    assert.equal(await runtime.dispatch("fetch", { request: { url, method: "GET" } }), undefined);
  }
});


test("versioned WASM bypasses the legacy worker's stale unversioned cache", async () => {
  const workerSource = await readFile(new URL("./fixtures/legacy-sw.js", import.meta.url), "utf8");
  const entry = build.precache.find(({ url }) => url.includes(".wasm?v="));
  assert.ok(entry);
  const path = entry.url.split("?")[0];
  const runtime = await worker({ workerSource, initial: {
    "minimoog-audio-v1": [[origin + path, new Response("stale filter bytes")]],
  } });
  const request = (url) => runtime.dispatch("fetch", { request: { url: origin + url, method: "GET" } });
  assert.equal(await (await request(path)).text(), "stale filter bytes");
  const updated = await (await request(entry.url)).arrayBuffer();
  const expected = await readFile(new URL(path.slice(1), dist));
  assert.deepEqual(Buffer.from(updated), expected);
});

// Reuse of the historical basic URL must not reuse its cached bytes.
for (const legacy of [false,true]) test(`renamed processor bypasses historical basic bytes (legacy ${legacy})`, async () => {
  const path = "/audio/moog-filters/huovilainen/huovilainen-worklet-processor.js";
  const old = await readFile(new URL("./fixtures/historical-huovilainen-basic.txt",import.meta.url));
  const digest=createHash("sha256").update(old).digest("hex").slice(0,16);
  const entry=build.precache.find(({url})=>url.startsWith(path+"?v="));assert.ok(entry);assert.notEqual(entry.url,path+"?v="+digest);
  const oldCache=[[origin+path,new Response(old)],[origin+path+"?v="+digest,new Response(old)]];
  const runtime=await worker({workerSource:legacy?await readFile(new URL('./fixtures/legacy-sw.js',import.meta.url),'utf8'):source,initial:{[legacy?'minimoog-audio-v1':'minimoog-release-previous']:oldCache}});
  if(!legacy){await runtime.dispatch('install');await runtime.dispatch('activate');}
  const response=await runtime.dispatch('fetch',{request:{url:origin+entry.url,method:'GET'}});
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(new URL(path.slice(1),dist)));
});

for(const legacy of [false,true])test(`delay asset upgrade bypasses old bytes (legacy ${legacy})`,async()=>{
 const path='/audio/audio-processors/delay-processor.js',old=await readFile(new URL('./fixtures/historical-delay-processor.txt',import.meta.url));
 const digest=createHash('sha256').update(old).digest('hex').slice(0,16),entry=build.precache.find(({url})=>url.startsWith(path+'?v='));assert.ok(entry);assert.notEqual(entry.url,path+'?v='+digest);
 const runtime=await worker({workerSource:legacy?await readFile(new URL('./fixtures/legacy-sw.js',import.meta.url),'utf8'):source,initial:{[legacy?'minimoog-audio-v1':'minimoog-release-previous']:[[origin+path,new Response(old)],[origin+path+'?v='+digest,new Response(old)]]}});
 if(!legacy){await runtime.dispatch('install');await runtime.dispatch('activate');}
 const response=await runtime.dispatch('fetch',{request:{url:origin+entry.url,method:'GET'}});assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(new URL(path.slice(1),dist)));
});
