import { strict as assert } from "assert";
import { initialGame } from "../../sdk/rules";
import { chooseAction } from "../strategy";
import { chooseAiAction, AiStrategyError } from "../ai";

describe("sample strategies", () => {
  it("chooses legal opening shots for both sides", () => {
    assert.equal(chooseAction({ game: initialGame(), side: "A" }), 11);
    assert.equal(chooseAction({ game: initialGame(), side: "B" }), 10);
  });
  it("validates the model response without a network call", async () => {
    const oldKey = process.env.OPENAI_API_KEY, oldFetch = globalThis.fetch;
    process.env.OPENAI_API_KEY = "mock-only";
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ output: [{ content: [{ type: "output_text", text: "11" }] }] }) })) as unknown as typeof fetch;
    try { assert.equal(await chooseAiAction({ game: initialGame(), side: "A" }, 5000), 11); }
    finally { globalThis.fetch = oldFetch; if (oldKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldKey; }
  });
  it("rejects an illegal model action", async () => {
    const oldKey = process.env.OPENAI_API_KEY, oldFetch = globalThis.fetch;
    process.env.OPENAI_API_KEY = "mock-only";
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ output: [{ content: [{ type: "output_text", text: "99" }] }] }) })) as unknown as typeof fetch;
    try { await assert.rejects(chooseAiAction({ game: initialGame(), side: "A" }, 5000), AiStrategyError); }
    finally { globalThis.fetch = oldFetch; if (oldKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldKey; }
  });
});
