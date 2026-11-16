import { request } from "node:https";
import { aiConfigured, supportModel, instructions, type SupportTurn } from "../bot/ai-prompt";
import { parseAiReply } from "../bot/ai-policy";
export { aiConfigured, supportModel, type SupportTurn } from "../bot/ai-prompt";

// Native HTTPS avoids loading the full Google SDK in the small-memory build.
export async function requestSupportAnswer(turns: SupportTurn[]) {
  if (!aiConfigured()) throw new Error("Gemini support is not configured");
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: instructions }] },
    contents: turns.map(turn => ({ role: turn.role, parts: [{ text: turn.text }] })),
    generationConfig: {
      maxOutputTokens: 8192, responseMimeType: "application/json",
      responseJsonSchema: {
        type: "object", additionalProperties: false,
        properties: { reply: { type: "string" }, needs_owner: { type: "boolean" } },
        required: ["reply", "needs_owner"],
      },
    },
  });
  const raw = await new Promise<string>((resolve, reject) => {
    const req = request(`https://generativelanguage.googleapis.com/v1beta/models/${supportModel}:generateContent`, {
      method: "POST", headers: {
        "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY!,
        "Content-Length": Buffer.byteLength(body),
      },
    }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Gemini request failed (${response.statusCode})`));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 64 * 1024) response.destroy(new Error("Gemini response too large"));
        else chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
    const timer = setTimeout(() => req.destroy(new Error("Gemini request timed out")), 25_000);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
    req.end(body);
  });
  const data = JSON.parse(raw);
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parseAiReply(parts.filter((p: { thought?: boolean }) => !p.thought)
    .map((p: { text?: string }) => p.text ?? "").join(""));
}
