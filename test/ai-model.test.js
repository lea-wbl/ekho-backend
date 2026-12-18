import test from "node:test";
import assert from "node:assert/strict";
import { createAiResponse } from "../src/services/ai-model.js";
import { env } from "../src/config/env.js";

env.openAiModels = ["gpt-6-luna", "gpt-5.4-mini"];
const gone = { status: 404, code: "model_not_found" };
const ok = { status: "completed", output_text: "ok" };

function fixture(...results) {
  const calls = [];
  let saved;
  const selections = {
    findById: async () => saved,
    updateOne: async (_, update) => { saved = update.$setOnInsert ?? update.$set; },
  };
  return { calls, run: (input) => createAiResponse({ input }, {
    responses: { create: async (request) => {
      calls.push(request);
      const result = results.shift();
      if (typeof result.status === "number") throw result;
      return result;
    } },
  }, selections) };
}

test("retry same input and use persisted model on a different request", async () => {
  const { calls, run } = fixture(gone, ok, ok);
  assert.equal((await run("summary")).model, "gpt-5.4-mini");
  await run("characters");
  assert.deepEqual(calls, [
    { input: "summary", model: "gpt-6-luna" },
    { input: "summary", model: "gpt-5.4-mini" },
    { input: "characters", model: "gpt-5.4-mini" },
  ]);
});

test("unrelated errors never change models", async () => {
  for (const status of [400, 401, 403, 404, 429, 500]) {
    const { calls, run } = fixture({ status });
    await assert.rejects(run("summary"));
    assert.equal(calls.length, 1);
  }
});

test("failed or incomplete replacements do not persist", async () => {
  for (const result of [gone, { status: "incomplete" }, { status: "completed", output_text: "" }]) {
    const { calls, run } = fixture(gone, result, ok);
    if (result === gone) await assert.rejects(run("summary"), /No configured/);
    else await run("summary");
    assert.equal((await run("characters")).model, "gpt-6-luna");
    assert.equal(calls.length, 3);
  }
});
