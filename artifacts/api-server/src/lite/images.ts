import type { Attachment } from "discord.js";
import { get } from "node:https";

// No native image processor in the 100 MB build. PNG uploads pass through.
export async function uploadedImage(attachment: Attachment, _kind: "proof" | "avatar" | "banner") {
  if (attachment.contentType !== "image/png" || attachment.size > 1024 * 1024) {
    throw new Error("The lightweight bot accepts PNG images up to 1 MB. Resize/convert your image before uploading.");
  }
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) {
    throw new Error("Upload the PNG directly to Discord.");
  }
  const image = await new Promise<Buffer>((resolve, reject) => {
    const req = get(url, response => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error("Could not download the image.")); return; }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1024 * 1024) response.destroy(new Error("Image exceeds 1 MB."));
        else chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks)));
      response.on("error", reject);
    });
    const timer = setTimeout(() => req.destroy(new Error("Image download timed out.")), 15_000);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
  });
  if (!image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error("Please upload a valid PNG image.");
  }
  return image;
}
export async function welcomeImage(): Promise<Buffer> {
  throw new Error("Generated welcome cards are disabled in the lightweight build.");
}
