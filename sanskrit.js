// sanskrit.js — does Sanskrit really need fewer tokens than English?
//
// Compares OpenAI's o200k_base (what TokCost uses) with Grantha, an open
// 128k-vocabulary BPE tokenizer trained on Sanskrit and English
// (https://github.com/GranthaLLM/tokenizer, Apache 2.0).
//
//   node sanskrit.js              # built-in Sanskrit / English pairs
//   node sanskrit.js -s           # also show where each tokenizer cuts
//   node sanskrit.js "सत्यमेव जयते"  # any text, both tokenizers
//
// The first run downloads Grantha's tokenizer.json (~19 MB) into .cache/grantha/.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { getEncoding } from "js-tiktoken";
import { Tokenizer } from "@huggingface/tokenizers";

const GRANTHA_URL = "https://raw.githubusercontent.com/GranthaLLM/tokenizer/main/release/hf/";
const CACHE = new URL("./.cache/grantha/", import.meta.url);

// Same meaning, Sanskrit and English. Translations are plain, not literary.
const PAIRS = [
  ["सः ग्रामं गच्छति।", "He is going to the village."],
  ["राजपुरुषः", "the king's man"],
  ["सत्यमेव जयते।", "Truth alone triumphs."],
  ["वसुधैव कुटुम्बकम्।", "The whole world is one family."],
  ["विद्या ददाति विनयम्।", "Knowledge gives humility."],
  [
    "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन। मा कर्मफलहेतुर्भूर्मा ते सङ्गोऽस्त्वकर्मणि॥",
    "You have a right to your actions alone, never to their fruits. Do not let the fruits of action be your motive, and do not be attached to inaction.",
  ],
  [
    "नारायणं निखिलपूर्णगुणैकदेहं सर्वज्ञमच्युतमपेतसमस्तदोषम् । प्राणस्य सर्वचिदचित्परमेश्वरस्य साक्षादधीश्वरमियां शरणं रमेशम् ॥",
    "I take refuge in Narayana, whose single body is made of every perfect quality, who knows all, never falls and is free of every fault; the direct lord of Prana, the supreme lord of all that is conscious and unconscious, the lord of Rama.",
  ],
];

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { show: { type: "boolean", short: "s" } },
});

const o200k = getEncoding("o200k_base");
const grantha = await loadGrantha();

const count = {
  o200k: (t) => o200k.encode(t).length,
  grantha: (t) => grantha.encode(t, { add_special_tokens: false }).ids.length,
};

// Sanity check against the example in Grantha's README (29 tokens).
const check = count.grantha(PAIRS.at(-1)[0]);
if (check !== 29) console.warn(`⚠️  Grantha gave ${check} tokens for the README verse, expected 29. Results may be off.\n`);

if (positionals.length) {
  for (const text of positionals) {
    console.log(`${text}\n  o200k ${count.o200k(text)}   Grantha ${count.grantha(text)}`);
    if (args.show) showSplits(text);
  }
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Pairs table
// ---------------------------------------------------------------------------

const rows = PAIRS.map(([sa, en]) => {
  const r = { Sanskrit: short(sa), words: `${words(sa)} vs ${words(en)}` };
  for (const name of ["o200k", "grantha"]) {
    const s = count[name](sa);
    const e = count[name](en);
    r[`${name} sa`] = s;
    r[`${name} en`] = e;
    r[`${name} sa÷en`] = (s / e).toFixed(2);
  }
  return r;
});
console.log("Same meaning in Sanskrit (sa) and English (en). sa÷en below 1.00 = Sanskrit needs fewer tokens.\n");
console.table(rows);

const total = (name, i) => PAIRS.reduce((n, p) => n + count[name](p[i]), 0);
for (const name of ["o200k", "grantha"]) {
  const sa = total(name, 0);
  const en = total(name, 1);
  console.log(`${name.padEnd(8)} all pairs: Sanskrit ${sa} tokens, English ${en} tokens → Sanskrit is ${(sa / en).toFixed(2)}× English`);
}

// The project's own paragraphs, to see the cost of specialising.
console.log("\nThe Session 2 paragraphs (Grantha was trained on Sanskrit + English only):\n");
console.table(
  ["english", "hindi", "gujarati"].map((name) => {
    const text = readFileSync(new URL(`./samples/${name}.txt`, import.meta.url), "utf8").trim();
    return { sample: name, o200k: count.o200k(text), grantha: count.grantha(text) };
  }),
);

if (args.show) {
  for (const [sa, en] of PAIRS) {
    showSplits(sa);
    showSplits(en);
  }
}

// ---------------------------------------------------------------------------

function showSplits(text) {
  const g = grantha.encode(text, { add_special_tokens: false }).ids.map((id) => grantha.decode([id]));
  const o = o200k.encode(text).map((id) => o200k.decode([id]));
  console.log(`\n${text}`);
  console.log(`  o200k   (${o.length}): ${o.join("|")}`);
  console.log(`  Grantha (${g.length}): ${g.join("|")}`);
}

async function loadGrantha() {
  mkdirSync(CACHE, { recursive: true });
  const files = {};
  for (const name of ["tokenizer.json", "tokenizer_config.json"]) {
    const path = new URL(name, CACHE);
    if (!existsSync(path)) {
      console.log(`Downloading Grantha ${name}…`);
      const res = await fetch(GRANTHA_URL + name);
      if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} for ${name}`);
      writeFileSync(path, await res.text());
    }
    files[name] = JSON.parse(readFileSync(path, "utf8"));
  }
  return new Tokenizer(files["tokenizer.json"], files["tokenizer_config.json"]);
}

function words(t) {
  return t.split(/\s+/).filter((w) => /[\p{L}\p{M}]/u.test(w)).length;
}

function short(t) {
  return t.length > 22 ? t.slice(0, 22) + "…" : t;
}
