import OpenAI from "openai";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

let openAiClient = null;

export function getOpenAiClient() {
  if (!env.openAiApiKey) {
    throw new HttpError(503, "OpenAI is not configured. Set OPENAI_API_KEY on the backend.");
  }

  if (!openAiClient) {
    openAiClient = new OpenAI({
      apiKey: env.openAiApiKey,
    });
  }

  return openAiClient;
}

const Selection = mongoose.model("AiModelSelection", new mongoose.Schema({
  _id: String,
  model: { type: String, required: true },
}, { timestamps: true, versionKey: false }));

function unavailable(error) {
  if (![400, 404, 410].includes(error?.status)) return false;
  return ["model_not_found", "model_deprecated", "model_retired", "model_decommissioned"]
    .includes(error.code ?? error.error?.code) ||
    /\bmodel\b[^.\n]{0,100}\b(deprecated|retired|decommissioned|shut down|no longer supported)\b/i.test(error.message ?? "");
}

// Shared by every process using this database. Changing the primary starts a new selection.
export async function createAiResponse(options, client = getOpenAiClient(), selections = Selection) {
  const models = [...new Set(env.openAiModels)];
  if (!models.length) throw new HttpError(503, "Configure OPENAI_MODELS.");
  const key = "reading:" + models[0];
  const saved = await selections.findById(key);
  const start = Math.max(0, models.indexOf(saved?.model));
  for (const model of models.slice(start)) {
    let response;
    try {
      response = await client.responses.create({ ...options, model });
    } catch (error) {
      if (!unavailable(error)) throw error;
      console.warn("OpenAI model unavailable", model, error.code);
      continue;
    }
    if (response.status === "completed" && response.output_text?.trim() && model !== models[start]) {
      // Concurrent retries must not overwrite a newer selection.
      if (saved) {
        await selections.updateOne({ _id: key, model: saved.model }, { $set: { model } });
      } else {
        await selections.updateOne({ _id: key }, { $setOnInsert: { model } }, { upsert: true });
      }
      console.warn("OpenAI fallback succeeded", model);
    }
    return { response, model };
  }
  throw new HttpError(503, "No configured AI model is available. Please contact support.");
}
