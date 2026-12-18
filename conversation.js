// conversation.js — what a long chat really costs when every turn resends the history
//
// Chat APIs are stateless: on turn n the client sends the system prompt plus
// every earlier user message and reply, then the new message. So input per
// turn grows linearly, and the running total grows with the square of the
// number of turns.
//
//   node conversation.js
//   node conversation.js -m claude-sonnet-5-5 -n 100 -u 80 -r 500
//   node conversation.js --csv chat.csv
//
// Options (all sizes are in tokens):
//   --model,    -m   model id from pricing.json (default gemini-3.8-flash)
//   --turns,    -n   number of turns (default 50)
//   --system,   -s   system prompt size (default 200)
//   --user,     -u   each user message (default 60)
//   --reply,    -r   each assistant reply (default 300)
//   --overhead       formatting tokens added per message (default 4)
//   --csv            also write the per-turn numbers to this file

import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { pricing, requestCost } from "./rates.js";

const { values: args } = parseArgs({
  options: {
    model: { type: "string", short: "m", default: "gemini-3.8-flash" },
    turns: { type: "string", short: "n", default: "50" },
    system: { type: "string", short: "s", default: "200" },
    user: { type: "string", short: "u", default: "60" },
    reply: { type: "string", short: "r", default: "300" },
    overhead: { type: "string", default: "4" },
    csv: { type: "string" },
  },
});

const model = pricing.models[args.model] ?? fail(`Unknown model "${args.model}". Run \`node cost.js --list\`.`);
const turns = whole(args.turns, "--turns", 1);
const system = whole(args.system, "--system");
const user = whole(args.user, "--user");
const reply = whole(args.reply, "--reply");
const overhead = whole(args.overhead, "--overhead");

// ---------------------------------------------------------------------------
// Simulate
// ---------------------------------------------------------------------------

const rows = [];
let history = system + (system ? overhead : 0); // what has been said so far
let totalTokens = 0;
let totalCost = 0;
let naiveTokens = 0; // if each turn only sent its own message (no memory)
let naiveCost = 0;

for (let t = 1; t <= turns; t++) {
  const input = history + user + overhead;
  const output = reply;
  const cost = requestCost(model, input, output);

  totalTokens += input + output;
  totalCost += cost;

  const naiveInput = system + (system ? overhead : 0) + user + overhead;
  naiveTokens += naiveInput + output;
  naiveCost += requestCost(model, naiveInput, output);

  rows.push({ turn: t, input, output, cost, totalTokens, totalCost, naiveTokens, naiveCost });
  history = input + reply + overhead; // the reply becomes part of the next turn's input
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

console.log(`${turns}-turn chat on ${args.model}: system ${system}, user ${user}, reply ${reply}, +${overhead} formatting per message (tokens)\n`);

const step = Math.max(1, Math.round(turns / 10));
console.table(
  rows
    .filter((r) => r.turn === 1 || r.turn % step === 0 || r.turn === turns)
    .map((r) => ({
      turn: r.turn,
      "input this turn": fmt(r.input),
      "cost this turn": usd(r.cost),
      "total tokens": fmt(r.totalTokens),
      "total cost": usd(r.totalCost),
      "no-history total": usd(r.naiveCost),
    })),
);

const first = rows[0];
const last = rows.at(-1);
console.log(`Last turn's input is ${(last.input / first.input).toFixed(1)}× the first turn's.`);
console.log(`Whole chat: ${fmt(last.totalTokens)} tokens, ${usd(last.totalCost)}.`);
console.log(`Without resending history it would be ${fmt(last.naiveTokens)} tokens, ${usd(last.naiveCost)} (${(last.totalCost / last.naiveCost).toFixed(1)}× cheaper).`);
if (last.input > model.context_window) {
  const over = rows.find((r) => r.input + r.output > model.context_window);
  console.log(`⚠️  Turn ${over.turn} goes over the ${fmt(model.context_window)}-token context window.`);
}

console.log("\nTotal tokens billed so far, by turn  (█ resending history   · no history)\n");
plot(rows);

if (args.csv) {
  const header = "turn,input_tokens,output_tokens,cost_usd,total_tokens,total_cost_usd,no_history_total_tokens,no_history_total_cost_usd";
  const lines = rows.map((r) => [r.turn, r.input, r.output, r.cost, r.totalTokens, r.totalCost, r.naiveTokens, r.naiveCost].join(","));
  writeFileSync(args.csv, [header, ...lines].join("\n") + "\n");
  console.log(`\nWrote ${args.csv}`);
}

// ---------------------------------------------------------------------------
// Terminal chart: one column per turn (bucketed if there are more than 60).
// ---------------------------------------------------------------------------

function plot(rows, height = 16) {
  const width = Math.min(rows.length, 60);
  const cols = Array.from({ length: width }, (_, i) => rows[Math.min(rows.length - 1, Math.floor(((i + 1) * rows.length) / width) - 1)]);
  const max = cols.at(-1).totalTokens;
  const label = (v) => fmt(Math.round(v)).padStart(11);

  for (let row = height; row >= 1; row--) {
    const level = (row / height) * max;
    let line = "";
    for (const c of cols) {
      if (c.totalTokens >= level) line += "█";
      else if (Math.abs(c.naiveTokens - level) < max / height / 2 || (row === 1 && c.naiveTokens < level)) line += "·";
      else line += " ";
    }
    const tick = row === height || row === Math.round(height / 2) || row === 1;
    console.log(`${tick ? label(level) : " ".repeat(11)} ┤${line}`);
  }
  console.log(`${" ".repeat(11)} └${"─".repeat(width)}`);
  const axis = `turn 1`.padEnd(width - String(rows.length).length - 5) + `turn ${rows.length}`;
  console.log(`${" ".repeat(13)}${axis}`);
}

// ---------------------------------------------------------------------------

function whole(s, name, min = 0) {
  const n = Number(s);
  if (!Number.isInteger(n) || n < min) fail(`${name} must be a whole number${min ? ` ≥ ${min}` : ""}, got "${s}".`);
  return n;
}

function fmt(n) {
  return n.toLocaleString("en-US");
}

function usd(n) {
  return `$${n.toFixed(n < 0.01 ? 6 : n < 1 ? 4 : 2)}`;
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
