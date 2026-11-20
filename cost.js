// cost.js — estimate the cost of one LLM request from pricing.json
//
// Interactive (arrow-key menus for model, prompt and output size):
//   node cost.js
//
// Flags skip the matching question; pass all of them to run without questions:
//   node cost.js --model gpt-5.5 --text "Hello there" --output 500
//   node cost.js -m claude-opus-5-5 -f prompt.txt -o 2000
//   cat prompt.txt | node cost.js -m gemini-4-carbon -o 800   (piped: needs --model)
//   node cost.js --list
//
// Options:
//   --model,  -m   model id from pricing.json
//   --text,   -t   prompt text
//   --file,   -f   read the prompt from a file
//   --output, -o   expected output tokens

import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import * as readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { select, search, input, number, editor, Separator } from "@inquirer/prompts";
import { getEncoding } from "js-tiktoken";

const pricing = JSON.parse(
  readFileSync(new URL("./pricing.json", import.meta.url), "utf8"),
);
const PROVIDER_NAMES = { openai: "OpenAI", anthropic: "Anthropic", google: "Google" };
const OUTPUT_PRESETS = [
  { name: "Short answer", tokens: 150 },
  { name: "Paragraph or two", tokens: 500 },
  { name: "Long answer / small code file", tokens: 2000 },
  { name: "Very long / large document", tokens: 8000 },
];

// js-tiktoken implements OpenAI's tokenizers. For other providers the count is
// an approximation; use the provider's own token-counting API for exact numbers.
const enc = getEncoding("o200k_base");

const { values: args } = parseArgs({
  options: {
    model: { type: "string", short: "m" },
    text: { type: "string", short: "t" },
    file: { type: "string", short: "f" },
    output: { type: "string", short: "o" },
    list: { type: "boolean", short: "l" },
  },
});

if (args.list) {
  listModels();
  process.exit(0);
}

// Validate any flags up front so typos fail fast.
if (args.model && !pricing.models[args.model]) fail(`Unknown model "${args.model}". Run \`node cost.js --list\`.`);
if (args.output !== undefined && parseTokens(args.output) === null) fail(`--output must be a whole number of tokens, got "${args.output}".`);

// ---------------------------------------------------------------------------
// Non-interactive: input is piped in, so we can't ask questions.
// ---------------------------------------------------------------------------
if (!stdin.isTTY) {
  if (!args.model) fail("When piping input, pass --model (and optionally --output).");
  const text = args.text ?? (args.file ? readFileSync(cleanPath(args.file), "utf8") : readFileSync(0, "utf8"));
  report(args.model, text, parseTokens(args.output ?? "500"));
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Interactive: ask for whatever wasn't passed as a flag.
// ---------------------------------------------------------------------------
try {
  let modelId = args.model ?? (await askModel());
  let text = args.text ?? (args.file ? readFileSync(cleanPath(args.file), "utf8") : await askPrompt());
  let outputTokens = args.output !== undefined ? parseTokens(args.output) : await askOutput();

  while (true) {
    report(modelId, text, outputTokens);
    console.log();

    const next = await select({
      message: "What next?",
      choices: [
        { name: "Same prompt, different model", value: "model" },
        { name: "Same prompt, different output size", value: "output" },
        { name: "New prompt", value: "prompt" },
        { name: "Quit", value: "quit" },
      ],
    });
    if (next === "model") modelId = await askModel(modelId);
    else if (next === "output") outputTokens = await askOutput(outputTokens);
    else if (next === "prompt") {
      text = await askPrompt();
      outputTokens = await askOutput(outputTokens);
    } else break;
  }
} catch (err) {
  // Ctrl+C inside a prompt
  if (err?.name === "ExitPromptError") console.log("Bye.");
  else throw err;
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

async function askModel(current) {
  const choices = [];
  let lastProvider;
  for (const [id, m] of Object.entries(pricing.models)) {
    if (m.provider !== lastProvider) {
      choices.push(new Separator(`── ${PROVIDER_NAMES[m.provider] ?? m.provider} ──`));
      lastProvider = m.provider;
    }
    choices.push({
      value: id,
      name: `${id.padEnd(24)} $${m.input_per_1m} in / $${m.output_per_1m} out${m.deprecated ? "  (deprecated)" : ""}`,
      short: id,
      description: `Context ${fmtInt(m.context_window)} tokens · max output ${fmtInt(m.max_output)}`,
    });
  }
  return select({
    message: "Model (prices per 1M tokens):",
    choices,
    default: current,
    pageSize: 15,
    loop: false,
  });
}

async function askPrompt() {
  const how = await select({
    message: "Prompt input:",
    choices: [
      { name: "Load from a file", value: "file", description: "Type a path or drag a file in; Tab/Enter opens folders" },
      { name: "Paste multi-line text", value: "paste", description: "Paste, then type END on its own line" },
      { name: "Type a one-line prompt", value: "line" },
      { name: "Write it in a text editor", value: "editor", description: `Opens ${process.env.VISUAL || process.env.EDITOR || "vi"}; save and close to continue` },
    ],
  });

  if (how === "line") return input({ message: "Prompt:", required: true });
  if (how === "editor") return editor({ message: "Prompt:", waitForUserInput: false });
  if (how === "paste") return readPasted();

  const path = await askFilePath();
  const text = readFileSync(path, "utf8");
  console.log(`Loaded ${path} (${fmtInt(text.length)} characters).`);
  return text;
}

async function askOutput(current) {
  const choice = await select({
    message: "Expected output length:",
    choices: [
      ...OUTPUT_PRESETS.map((p) => ({
        name: `${p.name.padEnd(32)} ~${fmtInt(p.tokens)} tokens`,
        value: p.tokens,
        short: `${fmtInt(p.tokens)} tokens`,
      })),
      { name: "Custom number…", value: "custom" },
    ],
    default: OUTPUT_PRESETS.some((p) => p.tokens === current) ? current : undefined,
  });
  if (choice !== "custom") return choice;
  return number({ message: "Output tokens:", min: 0, step: 1, required: true, default: current });
}

// File picker: type a path and matching files/folders are listed below.
// ↑/↓ to move, Tab to complete, Enter to pick a file. Enter on a folder opens it
// (search re-runs with the folder path when validation fails).
async function askFilePath() {
  return search({
    message: "File path:",
    pageSize: 10,
    source: (term) => fileSuggestions(term ?? ""),
    validate: (value) => {
      try {
        return statSync(value).isDirectory() ? "That's a folder. Press Tab to open it." : true;
      } catch {
        return "File not found.";
      }
    },
  });
}

function fileSuggestions(term) {
  const typed = cleanPath(term);
  // A full path to an existing file (e.g. dragged in) is offered as-is.
  try {
    if (typed && statSync(typed).isFile()) return [{ name: term, value: resolve(typed), short: typed }];
  } catch {}

  // Split "some/dir/par" into the folder to list ("some/dir") and the name prefix ("par").
  const endsWithSep = typed === "" || typed.endsWith("/");
  const dir = endsWithSep ? typed || "." : dirname(typed);
  const prefix = endsWithSep ? "" : basename(typed);
  const shownDir = term.slice(0, term.lastIndexOf("/") + 1); // keep what the user typed

  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.name.toLowerCase().startsWith(prefix.toLowerCase()))
    .filter((e) => prefix.startsWith(".") || !e.name.startsWith(".")) // hide dotfiles unless asked
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .slice(0, 200)
    .map((e) => {
      const isDir = e.isDirectory() || (e.isSymbolicLink() && isDirSafe(join(dir, e.name)));
      return {
        name: shownDir + e.name + (isDir ? "/" : ""),
        value: resolve(dir, e.name),
        short: e.name,
      };
    });
}

// Multi-line paste. Inquirer's input prompt submits on the first newline, so this
// uses plain readline and stops at a line that is exactly "END".
async function readPasted() {
  console.log("Paste or type your prompt. Type END on its own line when done.");
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const lines = [];
  for await (const line of rl) {
    if (line.trim() === "END") break;
    lines.push(line);
  }
  rl.close();
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function report(modelId, text, outputTokens) {
  const model = pricing.models[modelId];
  const inputTokens = enc.encode(text).length;
  const rates = currentRates(model, inputTokens);
  const inputCost = (inputTokens / 1e6) * rates.input;
  const outputCost = (outputTokens / 1e6) * rates.output;
  const total = inputCost + outputCost;

  console.log();
  console.log(`Model:                 ${modelId} (${model.provider})`);
  console.log(`Rates (per 1M tokens): $${rates.input} input / $${rates.output} output${rates.label ? `  [${rates.label}]` : ""}`);
  console.log(`Input tokens:          ${fmtInt(inputTokens)}${model.provider === "openai" ? "" : "  (approx: OpenAI tokenizer)"}`);
  console.log(`Expected output:       ${fmtInt(outputTokens)} tokens`);
  console.log("─".repeat(52));
  console.log(`Input cost:            ${usd(inputCost)}`);
  console.log(`Est. output cost:      ${usd(outputCost)}`);
  console.log(`Total per request:     ${usd(total)}`);
  console.log(`Per 1,000 requests:    ${usd(total * 1000)}`);

  const warnings = [];
  const used = inputTokens + outputTokens;
  if (used > model.context_window) {
    warnings.push(`Input + output = ${fmtInt(used)} tokens, over the ${fmtInt(model.context_window)}-token context window by ${fmtInt(used - model.context_window)}.`);
  }
  if (model.max_input && inputTokens > model.max_input) {
    warnings.push(`Input of ${fmtInt(inputTokens)} tokens exceeds the max input of ${fmtInt(model.max_input)}.`);
  }
  if (model.max_output && outputTokens > model.max_output) {
    warnings.push(`Expected output of ${fmtInt(outputTokens)} tokens exceeds the max output of ${fmtInt(model.max_output)}.`);
  }
  if (model.deprecated) warnings.push(`${modelId} is marked deprecated by ${model.provider}.`);

  console.log();
  if (warnings.length) {
    for (const w of warnings) console.log(`⚠️  WARNING: ${w}`);
  } else {
    console.log(`✓ Fits in context window (${fmtInt(used)} of ${fmtInt(model.context_window)} tokens, ${((used / model.context_window) * 100).toFixed(1)}%).`);
  }
}

// Picks the rates that apply today and for this input size.
function currentRates(m, inputTokens) {
  let input = m.input_per_1m;
  let output = m.output_per_1m;
  const labels = [];

  const today = new Date().toISOString().slice(0, 10);
  for (const change of m.price_changes ?? []) {
    if (change.effective <= today) {
      input = change.input_per_1m;
      output = change.output_per_1m;
      labels.push(`price from ${change.effective}`);
    }
  }

  const lc = m.long_context;
  if (lc && inputTokens > lc.above_input_tokens) {
    input = lc.input_per_1m;
    output = lc.output_per_1m;
    labels.push(`long-context rate, input > ${fmtInt(lc.above_input_tokens)}`);
  }

  return { input, output, label: labels.join("; ") };
}

function listModels() {
  console.log(`Prices in USD per 1M tokens (pricing.json updated ${pricing._meta.last_updated})\n`);
  console.log("model".padEnd(24) + "input".padStart(8) + "output".padStart(9) + "context".padStart(12));
  for (const [id, m] of Object.entries(pricing.models)) {
    console.log(
      id.padEnd(24) +
        `$${m.input_per_1m}`.padStart(8) +
        `$${m.output_per_1m}`.padStart(9) +
        fmtInt(m.context_window).padStart(12) +
        (m.deprecated ? "  (deprecated)" : ""),
    );
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

// Normalizes typed or drag-and-dropped paths: quotes, escaped spaces, ~.
function cleanPath(raw) {
  let p = raw.trim();
  if (/^(['"]).*\1$/.test(p)) p = p.slice(1, -1);
  else if (/^['"]/.test(p)) p = p.slice(1); // half-typed quoted path
  p = p.replace(/\\(.)/g, "$1");
  if (p === "~" || p.startsWith("~/")) p = homedir() + p.slice(1);
  return p;
}

function isDirSafe(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function parseTokens(s) {
  const n = Number(String(s).replace(/[,_\s]/g, ""));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function usd(n) {
  const digits = n === 0 ? 2 : n < 0.0001 ? 8 : n < 0.01 ? 6 : n < 1 ? 4 : 2;
  return `$${n.toFixed(digits)}`;
}

function fmtInt(n) {
  return n.toLocaleString("en-US");
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
