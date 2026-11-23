import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const result = await build({
  entryPoints: [new URL("../src/bot/images.ts", import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  plugins: [{
    name: "image-upload-test-adapter",
    setup(builder) {
      builder.onResolve({ filter: /^sharp$/ }, () => ({ path: "sharp", namespace: "mock" }));
      builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
        contents: `export default function sharp() {
          return {
            metadata: async () => globalThis.__imageUploadTest.metadata,
            resize() { globalThis.__imageUploadTest.resized = true; return this; },
            png() { return this; },
            toBuffer: async () => Buffer.from("converted-static-image"),
          };
        }`,
        loader: "js",
      }));
    },
  }],
});
const { uploadedImage } = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`,
);

function setup(t, { size = 9 * 1024 * 1024, format = "gif", pages = 2 } = {}) {
  const source = Buffer.from("GIF89a-animated-test-data");
  globalThis.__imageUploadTest = { metadata: { format, pages }, resized: false };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(source);
  t.after(() => { globalThis.fetch = originalFetch; });
  return {
    source,
    attachment: {
      contentType: `image/${format}`,
      size,
      url: "https://cdn.discordapp.com/attachments/test/animated.gif",
    },
  };
}

test("banner uploads preserve animated GIF data and accept files above the old 8 MB limit", async (t) => {
  const { source, attachment } = setup(t);
  const uploaded = await uploadedImage(attachment, "banner");
  assert.deepEqual(uploaded, source);
  assert.equal(globalThis.__imageUploadTest.resized, false);
});

test("banner uploads reject files above the 25 MB limit", async (t) => {
  const { attachment } = setup(t, { size: 25 * 1024 * 1024 + 1 });
  await assert.rejects(uploadedImage(attachment, "banner"), /smaller than 25 MB/);
});

test("profile images retain the existing 8 MB limit", async (t) => {
  const { attachment } = setup(t, { size: 8 * 1024 * 1024 + 1, format: "png", pages: 1 });
  await assert.rejects(uploadedImage(attachment, "avatar"), /smaller than 8 MB/);
});
