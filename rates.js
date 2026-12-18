// rates.js — pricing helpers shared by cost.js and verify.js

import { readFileSync } from "node:fs";

export const pricing = JSON.parse(
  readFileSync(new URL("./pricing.json", import.meta.url), "utf8"),
);

// Picks the rates that apply today and for this input size.
export function currentRates(m, inputTokens) {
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
    labels.push(`long-context rate, input > ${lc.above_input_tokens.toLocaleString("en-US")}`);
  }

  return { input, output, label: labels.join("; ") };
}

// Dollar cost of one request.
export function requestCost(m, inputTokens, outputTokens) {
  const r = currentRates(m, inputTokens);
  return (inputTokens / 1e6) * r.input + (outputTokens / 1e6) * r.output;
}
