// verify.js — compare TokCost's estimates with what the providers actually report
//
// Keys are read from environment variables or a .env file next to this script
// (never pass them as flags; .env is git-ignored):
//   GEMINI_API_KEY                for Google models
//   ANTHROPIC_API_KEY or ANT_KEY  for Anthropic models
//
// Free check (default): exact input token counts from each provider's
// token-counting endpoint. No text is generated, so nothing is billed.
//   node verify.js -f Test.txt
//   node verify.js -t "Hello there" -m gemini-3.8-flash -m claude-haiku-4-5
//
// Live check (costs a little money): sends the prompt for real, then compares
// the estimated cost with the cost of the tokens the provider says it used.
//   node verify.js -f Test.txt -m gemini-3.8-flash --live -o 300
//
// Options:
//   --text, -t     prompt text
//   --file, -f     read the prompt from a file
//   --model, -m    model id from pricing.json (repeatable). Default: every
//                  non-deprecated model whose provider has a key set
//   --live         generate a real response and compare costs
//   --output, -o   max output tokens for --live (default 300)
//
// OpenAI models aren't checked here: js-tiktoken is OpenAI's own tokenizer,
// so TokCost's input count for them is already exact for plain text.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { getEncoding } from "js-tiktoken";
import { pricing, requestCost } from "./rates.js";

// Load keys from .env next to this script, if there is one. Variables already
// set in the shell win over the file.
try {
  process.loadEnvFile(new URL("./.env", import.meta.url));
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

const KEYS = {
  google: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
  anthropic: process.env.ANTHROPIC_API_KEY || process.env.ANT_KEY,
};
const KEY_NAMES = { google: "GEMINI_API_KEY", anthropic: "ANTHROPIC_API_KEY or ANT_KEY" };

const { values: args } = parseArgs({
  options: {
    text: { type: "string", short: "t" },
    file: { type: "string", short: "f" },
    model: { type: "string", short: "m", multiple: true },
    live: { type: "boolean" },
    output: { type: "string", short: "o", default: "300" },
  },
});

const text = args.text ?? (args.file ? readFileSync(args.file, "utf8") : fail("Pass --text or --file."));
const maxOutput = Number(args.output);
if (!Number.isInteger(maxOutput) || maxOutput <= 0) fail("--output must be a positive whole number.");

const modelIds = args.model ?? Object.keys(pricing.models).filter((id) => {
  const m = pricing.models[id];
  return !m.deprecated && KEYS[m.provider];
});
for (const id of modelIds) {
  const m = pricing.models[id];
  if (!m) fail(`Unknown model "${id}". Run \`node cost.js --list\`.`);
  if (m.provider === "openai") fail(`${id}: OpenAI models don't need verifying (tiktoken is exact).`);
  if (!KEYS[m.provider]) fail(`${id}: set ${KEY_NAMES[m.provider]} first.`);
}
if (!modelIds.length) fail("No API keys found. Put GEMINI_API_KEY and/or ANT_KEY in .env.");

const enc = getEncoding("o200k_base");
const estimatedInput = enc.encode(text).length;

// A tiny prompt whose count is almost all message formatting. Subtracting it
// splits the gap into a fixed overhead and the tokenizer difference.
const BASELINE = "hi";
const baselineEst = enc.encode(BASELINE).length;
console.log(`Prompt: ${text.length.toLocaleString("en-US")} characters, TokCost estimate ${estimatedInput} input tokens`);
console.log(args.live ? `Mode: LIVE (generating up to ${maxOutput} output tokens per model; this is billed)\n` : "Mode: free token count (nothing generated)\n");

const rows = [];
for (const id of modelIds) {
  const m = pricing.models[id];
  try {
    if (args.live) {
      const u = await generate(m.provider, id, text, maxOutput);
      const est = requestCost(m, estimatedInput, maxOutput);
      const actual = requestCost(m, u.input, u.output);
      rows.push({
        model: id,
        "est in": estimatedInput,
        "real in": u.input,
        "real out": u.output + (u.thinking ? ` (${u.thinking} thinking)` : ""),
        "est $": usd(est),
        "real $": usd(actual),
        "in diff": pct(estimatedInput, u.input),
      });
    } else {
      const real = await countTokens(m.provider, id, text);
      const overhead = (await countTokens(m.provider, id, BASELINE)) - baselineEst;
      rows.push({
        model: id,
        "est in": estimatedInput,
        "real in": real,
        "in diff": pct(estimatedInput, real),
        overhead,
        "text ratio": `×${((real - overhead) / estimatedInput).toFixed(2)}`,
        "est in $": usd(requestCost(m, estimatedInput, 0)),
        "real in $": usd(requestCost(m, real, 0)),
      });
    }
  } catch (err) {
    rows.push({ model: id, error: err.message.slice(0, 80) });
  }
}
console.table(rows);
console.log("in diff = how far TokCost's input count is from the provider's (negative = TokCost undercounts).");
if (!args.live) {
  console.log(`overhead   = fixed message-formatting tokens: provider count for "${BASELINE}" minus TokCost's (${baselineEst}).`);
  console.log("text ratio = (real in − overhead) ÷ est in: the provider's tokenizer vs OpenAI's on this text (×1.00 = same).");
}
else console.log("est $ assumes the full --output length; real output is usually shorter. Thinking tokens are billed as output.");

// ---------------------------------------------------------------------------
// Provider calls
// ---------------------------------------------------------------------------

async function countTokens(provider, model, text) {
  if (provider === "anthropic") {
    const r = await anthropic("/v1/messages/count_tokens", { model, messages: [{ role: "user", content: text }] });
    return r.input_tokens;
  }
  const r = await gemini(model, "countTokens", { contents: [{ role: "user", parts: [{ text }] }] });
  return r.totalTokens;
}

async function generate(provider, model, text, maxTokens) {
  if (provider === "anthropic") {
    const r = await anthropic("/v1/messages", {
      model,
      max_tokens: maxTokens,
      messages: [{ role: "user", content: text }],
    });
    return { input: r.usage.input_tokens, output: r.usage.output_tokens };
  }
  const r = await gemini(model, "generateContent", {
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: { maxOutputTokens: maxTokens },
  });
  const u = r.usageMetadata ?? {};
  const thinking = u.thoughtsTokenCount ?? 0;
  return { input: u.promptTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + thinking, thinking };
}

async function anthropic(path, body) {
  return post(`https://api.anthropic.com${path}`, body, {
    "x-api-key": KEYS.anthropic,
    "anthropic-version": "2023-06-01",
  });
}

async function gemini(model, method, body) {
  return post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}`, body, {
    "x-goog-api-key": KEYS.google,
  });
}

async function post(url, body, headers) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${json.error?.message ?? res.statusText}`);
  return json;
}

// ---------------------------------------------------------------------------

function pct(est, real) {
  if (!real) return "n/a";
  const d = ((est - real) / real) * 100;
  return `${d > 0 ? "+" : ""}${d.toFixed(1)}%`;
}

function usd(n) {
  return `$${n.toFixed(n < 0.01 ? 6 : 4)}`;
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
