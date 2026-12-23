import { GoogleGenAI, type Content } from "@google/genai";
import { parseAiReply } from "./ai-policy";
import { aiConfigured, supportModel, instructions, scamInstructions, type SupportTurn } from "./ai-prompt";
export { aiConfigured, supportModel, type SupportTurn } from "./ai-prompt";

// This is the direct Gemini Developer API, not the paid Replit proxy.
// Free-tier availability/quotas are controlled by the user's Google project.
export async function requestSupportAnswer(turns: SupportTurn[], options: { scamReport?: boolean } = {}) {
  if (!aiConfigured()) throw new Error("Gemini support is not configured");
  const client = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!,
    vertexai: false,
    httpOptions: {
      timeout: 25_000,
      retryOptions: {
        attempts: 2, initialDelay: 1, maxDelay: 2,
        // Do not repeatedly retry a depleted free-tier quota.
        httpStatusCodes: [408, 500, 502, 503, 504],
      },
    },
  });
  const contents: Content[] = [];
  for (const turn of turns) {
    const previous = contents.at(-1);
    if (previous?.role === turn.role) previous.parts!.push({ text: turn.text });
    else contents.push({ role: turn.role, parts: [{ text: turn.text }] });
  }
  const response = await client.models.generateContent({
    model: supportModel,
    contents,
    config: {
      systemInstruction: options.scamReport ? instructions + scamInstructions : instructions,
      maxOutputTokens: 8192,
      responseMimeType: "application/json",
      responseJsonSchema: {
        type: "object", additionalProperties: false,
        properties: { reply: { type: "string" }, needs_owner: { type: "boolean" } },
        required: ["reply", "needs_owner"],
      },
    },
  });
  return parseAiReply(response.text ?? "");
}
