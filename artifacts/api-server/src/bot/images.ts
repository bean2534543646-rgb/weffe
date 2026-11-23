import sharp from "sharp";
import type { Attachment } from "discord.js";

const xml = (s: string) => s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

export async function discordImage(url: string, maxBytes = 8 * 1024 * 1024): Promise<Buffer> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(parsed.hostname)) {
    throw new Error("Please use an image uploaded directly to Discord.");
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
  if (!response.ok || !response.body) throw new Error("Couldn't download the Discord image. Please upload it again.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) {
      await response.body.cancel().catch(() => {});
      throw new Error(`Image must be smaller than ${Math.floor(maxBytes / (1024 * 1024))} MB.`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function uploadedImage(attachment: Attachment, kind: "proof" | "avatar" | "banner") {
  const maxBytes = kind === "banner" ? 25 * 1024 * 1024 : 8 * 1024 * 1024;
  if (!attachment.contentType?.startsWith("image/") || attachment.size > maxBytes) {
    throw new Error(`Please attach an image smaller than ${Math.floor(maxBytes / (1024 * 1024))} MB.`);
  }
  const source = await discordImage(attachment.url, maxBytes);
  const image = sharp(source, { limitInputPixels: 25_000_000 });
  const metadata = await image.metadata();
  if (!["jpeg", "png", "webp", "gif", "avif"].includes(metadata.format ?? "")) throw new Error("Use a PNG, JPG, WebP, GIF, or AVIF image.");
  // Keep animated GIF bytes intact. Re-encoding through Sharp would flatten the
  // animation, so pass the original validated asset to Discord for banners.
  if (kind === "banner" && metadata.format === "gif" && (metadata.pages ?? 1) > 1) return source;
  const sizes = kind === "avatar" ? [512, 512] : kind === "banner" ? [1200, 480] : [1600, 1600];
  return image.resize(sizes[0], sizes[1], { fit: kind === "proof" ? "inside" : "cover", withoutEnlargement: kind === "proof" }).png().toBuffer();
}

export async function welcomeImage(name: string, avatarUrl: string, position: string) {
  // Both development and production execute dist/index.mjs; avoid depending on cwd.
  const bg = await sharp(new URL("../assets/welcome-background.png", import.meta.url).pathname)
    .resize(1000, 440, { fit: "cover" }).blur(9).png().toBuffer();
  const avatar = await sharp(await discordImage(avatarUrl), { limitInputPixels: 25_000_000 })
    .resize(154, 154).composite([{ input: Buffer.from('<svg width="154" height="154"><circle cx="77" cy="77" r="77" fill="white"/></svg>'), blend: "dest-in" }]).png().toBuffer();
  const overlay = Buffer.from(`<svg width="1000" height="440" xmlns="http://www.w3.org/2000/svg">
    <rect width="1000" height="440" fill="#051533" opacity=".52"/>
    <rect x="34" y="36" width="932" height="368" rx="22" fill="#071a3d" opacity=".62" stroke="#458cf3"/>
    <text x="66" y="89" font-family="sans-serif" font-size="18" font-weight="bold" fill="#91bfff" letter-spacing="4">SHOCK MARKET</text>
    <circle cx="143" cy="228" r="82" fill="#5b9fff"/>
    <text x="258" y="198" font-family="sans-serif" font-size="31" font-weight="bold" fill="white">Welcome to Shock Market!</text>
    <text x="258" y="247" font-family="sans-serif" font-size="29" fill="#dceaff">${xml(name.slice(0, 28))}</text>
    <text x="258" y="286" font-family="sans-serif" font-size="22" fill="#a7caff">You are the ${xml(position)} member!</text>
    <path d="M66 356H934" stroke="#3e8dff" stroke-width="3"/>
    </svg>`);
  return sharp(bg).composite([{ input: overlay }, { input: avatar, left: 66, top: 151 }]).png().toBuffer();
}
