// experiments.js — Session 2: the same meaning in different forms, side by side
//
//   node experiments.js            # print the table
//   node experiments.js --write    # also save it to experiments.md (your log)
//
// Columns:
//   Chars       characters as you'd count them (Unicode code points)
//   Bytes       UTF-8 bytes; tokenizers work on bytes, not letters
//   Tokens      o200k_base (GPT-4o and later)
//   Chars/tok   higher = more text per token = cheaper
//   cl100k      the same text with the older GPT-4 tokenizer, for comparison
//
//   node experiments.js --fertility
// prints tokens per word (fertility) for the language paragraphs instead.
// 1.0 = one token per word; higher = words get cut into more pieces.
// Grantha (Sanskrit + English) is included once sanskrit.js has cached it.

import { readFileSync, writeFileSync } from "node:fs";
import { getEncoding } from "js-tiktoken";
import { isGranthaCached, loadGrantha } from "./grantha.js";

const o200k = getEncoding("o200k_base");
const cl100k = getEncoding("cl100k_base");
const sample = (name) => readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8").trim();

if (process.argv.includes("--fertility")) {
  await fertility();
  process.exit(0);
}

async function fertility() {
  const tokenizers = {
    cl100k: (t) => cl100k.encode(t).length,
    o200k: (t) => o200k.encode(t).length,
  };
  if (isGranthaCached()) {
    const g = await loadGrantha();
    tokenizers.grantha = (t) => g.encode(t, { add_special_tokens: false }).ids.length;
  }

  const langs = ["english", "hindi", "gujarati", "hinglish"];
  const rows = langs.map((name) => {
    const text = sample(`${name}.txt`);
    const words = text.split(/\s+/).filter((w) => /[\p{L}\p{M}]/u.test(w)).length;
    const row = { sample: name, words };
    for (const [tk, count] of Object.entries(tokenizers)) {
      const n = count(text);
      row[`${tk} tokens`] = n;
      row[`${tk} tok/word`] = (n / words).toFixed(2);
    }
    return row;
  });

  console.log("Fertility = tokens per word (lower is better). Same paragraph, four forms.\n");
  console.table(rows);
  console.log("Words differ by language for the same meaning, so compare total tokens for cost and tok/word for how well words survive.");
  if (!tokenizers.grantha) console.log("Run `node sanskrit.js` once to add the Grantha column.");
}

const data = {
  name: "Rahul",
  age: 22,
  city: "Ahmedabad",
  skills: ["JavaScript", "Python", "React"],
  isStudent: true,
};

const cases = [
  ["Paragraph in English", sample("english.txt")],
  ["Same paragraph in Hindi", sample("hindi.txt")],
  ["Same paragraph in Gujarati", sample("gujarati.txt")],
  ["Same paragraph in Hinglish (Latin script)", sample("hinglish.txt")],
  ["Data as pretty JSON", JSON.stringify(data, null, 2)],
  ["Same data as minified JSON", JSON.stringify(data)],
  ["A JS function", sample("function.js")],
  ["1234567890", "1234567890"],
  ["one two three … zero", "one two three four five six seven eight nine zero"],
  ["1,234,567,890", "1,234,567,890"],
];

const rows = cases.map(([label, text]) => {
  const chars = [...text].length;
  const tokens = o200k.encode(text).length;
  return {
    Input: label,
    Chars: chars,
    Bytes: Buffer.byteLength(text, "utf8"),
    Tokens: tokens,
    "Chars/tok": (chars / tokens).toFixed(2),
    cl100k: cl100k.encode(text).length,
  };
});

console.table(rows);

const english = rows[0].Tokens;
console.log("Relative to the English paragraph (o200k):");
for (const r of rows.slice(1, 4)) console.log(`  ${r.Input.padEnd(42)} ${(r.Tokens / english).toFixed(2)}× the tokens`);
console.log(`Minified JSON saves ${(100 - (rows[5].Tokens / rows[4].Tokens) * 100).toFixed(0)}% of the pretty version's tokens.`);

if (process.argv.includes("--write")) {
  const cols = Object.keys(rows[0]);
  const md = [
    "# Session 2: token experiments",
    "",
    `Run on ${new Date().toISOString().slice(0, 10)} with \`node experiments.js --write\`. Tokens = o200k_base; cl100k = older GPT-4 tokenizer.`,
    "",
    `| ${cols.join(" | ")} |`,
    `|${cols.map((c, i) => (i === 0 ? "---" : "---:")).join("|")}|`,
    ...rows.map((r) => `| ${cols.map((c) => r[c]).join(" | ")} |`),
    "",
    "",
  ].join("\n");

  // Keep the notes already written below the table; only the table is regenerated.
  const file = new URL("./experiments.md", import.meta.url);
  let notes = "## What I noticed\n\n- \n";
  try {
    const old = readFileSync(file, "utf8");
    const at = old.indexOf("## What I noticed");
    if (at !== -1) notes = old.slice(at);
  } catch {}
  writeFileSync(file, md + notes);
  console.log("\nSaved experiments.md");
}
