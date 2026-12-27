import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = join(root, "public/audio/moog-filters");
const published = join(root, "dist/audio/moog-filters");

async function compareTree(from, to) {
  const entries = await readdir(from, { withFileTypes: true });
  assert.deepEqual((await readdir(to)).sort(), entries.map((entry) => entry.name).sort());
  for (const entry of entries) {
    const a = join(from, entry.name);
    const b = join(to, entry.name);
    if (entry.isDirectory()) await compareTree(a, b);
    else assert.deepEqual(await readFile(b), await readFile(a), `${b} differs from matching source asset`);
  }
}

await compareTree(source, published);
assert.deepEqual((await readdir(published, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name), ["huovilainen"]);
const required = [
  "COPYING.LESSER", "LICENSE.MIT", "UNLICENSE", "THIRD_PARTY_NOTICES.md", "NOTICE.html",
  "huovilainen/huovilainenFilterKernel.c", "huovilainen/huovilainenFilterKernel.wasm",
  "huovilainen/build.sh", "huovilainen/README.md", "huovilainen/SHA256SUMS",
  "huovilainen/huovilainen-worklet-processor.js", "huovilainen/huovilainen-worklet-processor-optimized.js",
];
for (const file of required) assert.ok((await readFile(join(published, file))).length, `Missing deployed licensing/source asset: ${file}`);

const kernel = await readFile(join(published, "huovilainen/huovilainenFilterKernel.c"), "utf8");
const header = kernel.slice(0, kernel.indexOf("#include"));
for (const notice of [
  "SPDX-License-Identifier: LGPL-2.1-or-later",
  "Copyright (c) Victor Lazzarini, 2004.",
  "Dimitri Diakopoulos and MoogLadders contributors.",
  "Minimoog C/WASM adaptation by Steve Barakat",
  "2026-12-27 (Minimoog PR #29)",
  "This library is free software", "any later version", "WITHOUT ANY WARRANTY",
]) assert.ok(header.includes(notice), `Missing C-source notice: ${notice}`);

const readme = await readFile(join(published, "huovilainen/README.md"), "utf8");
const notices = await readFile(join(published, "THIRD_PARTY_NOTICES.md"), "utf8");
const html = await readFile(join(published, "NOTICE.html"), "utf8");
const rootNotices = await readFile(join(root, "THIRD_PARTY_NOTICES.md"), "utf8");
for (const [name, text] of [["build README", readme], ["deployed notices", notices], ["notice page", html], ["root notices", rootNotices]]) {
  assert.ok(text.includes("2026-12-27") && text.includes("PR #29"), `${name}: missing dated PR #29 modification record`);
}
assert.ok(notices.includes("LGPL-2.1-or-later") && notices.includes("Original application/worklet code remains [MIT]"));
assert.match(await readFile(join(published, "COPYING.LESSER"), "utf8"), /GNU LESSER GENERAL PUBLIC LICENSE[\s\S]*Version 2\.1, February 1999/);
assert.match(await readFile(join(published, "LICENSE.MIT"), "utf8"), /Permission is hereby granted/);
assert.match(await readFile(join(published, "UNLICENSE"), "utf8"), /free and unencumbered software released into the public domain/);
assert.ok(readme.includes("Emscripten 4.0.14") && readme.includes("emcc -O3 -sSIDE_MODULE=1"));
assert.ok(readme.includes("bash build.sh --check") && readme.includes("frameCount / sampleRate"));

const binary = await readFile(join(published, "huovilainen/huovilainenFilterKernel.wasm"));
for (const { name, kind } of WebAssembly.Module.imports(new WebAssembly.Module(binary))) {
  if (kind === "function") assert.ok(readme.includes(`\`${name}\``), `Missing documented build/interface import: ${name}`);
}
const manifest = await readFile(join(published, "huovilainen/SHA256SUMS"), "utf8");
for (const file of ["huovilainenFilterKernel.c", "huovilainenFilterKernel.wasm", "build.sh"]) {
  const expected = manifest.trim().split("\n").find(line => line.endsWith(`  ${file}`))?.split("  ")[0];
  const actual = createHash("sha256").update(await readFile(join(published, "huovilainen", file))).digest("hex");
  assert.equal(actual, expected, `Deployed corresponding-source checksum: ${file}`);
}
for (const [, href] of html.matchAll(/href="([^\"]+)"/g)) {
  if (href.startsWith("/") || href.startsWith("https://")) continue;
  assert.ok((await readFile(join(published, href))).length, `Missing deployed notice link: ${href}`);
}
console.log("Production filter assets include exact matching source, dated modification notices, licenses, interfaces and reproducible build instructions.");
