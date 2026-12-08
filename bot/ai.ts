import { BotView } from "./strategy";
import { isLegal } from "../sdk/rules";

export class AiStrategyError extends Error {}

/** Optional OpenAI Responses (or OpenAI-compatible chat/completions via OPENAI_BASE_URL) strategy. No hidden opponent action is supplied. */
export async function chooseAiAction(view: BotView, timeoutMs: number): Promise<number> {
  const baseUrl = process.env.OPENAI_BASE_URL?.replace(/\/+$/, "");
  const apiKey = process.env.OPENAI_API_KEY || (baseUrl && /localhost|127\.0\.0\.1/.test(baseUrl) ? "local" : undefined);
  if (!apiKey) throw new AiStrategyError("OPENAI_API_KEY is missing");
  const legal = Array.from({ length: 13 }, (_, n) => n).filter((n) => isLegal(view.game, view.side, n));
  const systemPrompt = "You are a Ringside grid battle agent. Reply with exactly one integer action code from the legal list. No explanation.";
  const userPayload = JSON.stringify({ side: view.side, game: view.game, legalActions: legal });
  const url = baseUrl ? `${baseUrl}/chat/completions` : "https://api.openai.com/v1/responses";
  const body = baseUrl
    ? {
        model: process.env.OPENAI_MODEL || "qwen3.5:2b",
        temperature: 0,
        max_tokens: 32,
        reasoning_effort: "none",
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPayload }],
      }
    : {
        model: process.env.OPENAI_MODEL || "gpt-6.2-sol",
        store: false,
        max_output_tokens: 32,
        instructions: systemPrompt,
        input: userPayload,
      };
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new AiStrategyError(`Model request failed with HTTP ${response.status}`);
  const data: any = await response.json();
  const rawText = baseUrl
    ? String(data.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim()
    : (data.output ?? []).flatMap((item: any) => item.content ?? []).filter((item: any) => item.type === "output_text").map((item: any) => item.text).join("").trim();
  const match = rawText.match(/\b(\d{1,2})\b/);
  if (!match) throw new AiStrategyError(`Model returned no action code: ${rawText.slice(0, 40)}`);
  const action = Number(match[1]);
  if (!legal.includes(action)) throw new AiStrategyError(`Model returned illegal action ${action}`);
  return action;
}
