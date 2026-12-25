import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";

type AudioAssetManifest = Record<string, { version: string; integrity: string }>;

const LOADABLE_AUDIO_ASSET = /\.(js|wasm|wav)$/;

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    // Finder metadata is mutable and is not part of an app release.
    .filter((entry) => entry.name !== ".DS_Store")
    .flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

export function createAudioAssetManifest(publicDir: string): AudioAssetManifest {
  const audioDir = join(publicDir, "audio");
  return Object.fromEntries(
    listFiles(audioDir)
      .filter((file) => LOADABLE_AUDIO_ASSET.test(file))
      .sort()
      .map((file) => {
        const digest = createHash("sha256").update(readFileSync(file)).digest();
        const urlPath = `/${relative(publicDir, file).split(sep).join("/")}`;
        return [
          urlPath,
          {
            version: digest.toString("hex").slice(0, 16),
            integrity: `sha256-${digest.toString("base64")}`,
          },
        ];
      })
  );
}

export function audioAssetsPlugin(publicDir: string): Plugin {
  const audioDir = join(publicDir, "audio");
  let outputDir: string;
  let building = false;
  return {
    name: "minimoog-audio-assets",
    config: () => ({
      define: {
        __AUDIO_ASSETS__: JSON.stringify(createAudioAssetManifest(publicDir)),
      },
    }),
    configResolved(config) {
      building = config.command === "build";
      outputDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!building) return;
      // Include every shipped file, including lazy chunks, fonts and filter notices.
      const entries = listFiles(outputDir)
        .filter((file) => relative(outputDir, file) !== "sw.js")
        .sort()
        .map((file) => {
          const integrity = `sha256-${createHash("sha256").update(readFileSync(file)).digest("base64")}`;
          return { url: `/${relative(outputDir, file).split(sep).join("/")}`, integrity };
        });
      const audio = createAudioAssetManifest(publicDir);
      const precache = entries.flatMap((entry) => audio[entry.url]
        ? [entry, { ...entry, url: `${entry.url}?v=${audio[entry.url].version}` }]
        : [entry]);
      const template = readFileSync(join(publicDir, "sw.js"), "utf8");
      const version = createHash("sha256").update(JSON.stringify(precache)).update(template).digest("hex").slice(0, 16);
      writeFileSync(join(outputDir, "sw.js"), template.replace(
        "/* BUILD_MANIFEST */ null",
        JSON.stringify({ version, precache })
      ));
    },
    configureServer(server) {
      const restartOnAudioChange = (file: string) => {
        if (file.startsWith(audioDir) && LOADABLE_AUDIO_ASSET.test(file)) {
          server.restart();
        }
      };
      server.watcher.add(audioDir);
      server.watcher.on("change", restartOnAudioChange);
      server.watcher.on("add", restartOnAudioChange);
      server.watcher.on("unlink", restartOnAudioChange);
    },
  };
}
