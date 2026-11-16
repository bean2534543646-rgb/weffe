import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { build } = createRequire(path.join(root, "artifacts/api-server/package.json"))("esbuild");
const src = path.join(root, "artifacts/api-server/src");
const probe = process.argv.includes("--probe");
await mkdir(path.join(root, "generated-artifacts/lite-build"), { recursive: true });
await build({
  ...(probe ? { stdin: {
    contents: 'export {startBot,stopBot,botStatus} from "./bot"; export {pool} from "@workspace/db"; export {requestSupportAnswer} from "./lite/ai-provider";',
    resolveDir: src, sourcefile: path.join(src, "memory-probe.ts"), loader: "ts",
  } } : { entryPoints: [path.join(src, "lite/index.ts")] }),
  outfile: path.join(root, `generated-artifacts/lite-build/${probe ? "probe" : "index"}.mjs`),
  bundle: true, platform: "node", format: "esm", minify: true,
  external: ["pg-native"],
  banner: { js: 'import {createRequire} from "node:module"; const require=createRequire(import.meta.url);' },
  plugins: [{
    name: "lightweight-adapters",
    setup(b) {
      b.onResolve({ filter: /\/(ai-provider|images|logger)$/ }, args => {
        if (!args.importer.startsWith(src + path.sep)) return;
        const name = path.basename(args.path);
        return { path: path.join(src, "lite", `${name}.ts`) };
      });
    },
  }],
});
