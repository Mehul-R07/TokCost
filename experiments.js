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

import { readFileSync, writeFileSync } from "node:fs";
import { getEncoding } from "js-tiktoken";

const o200k = getEncoding("o200k_base");
const cl100k = getEncoding("cl100k_base");
const sample = (name) => readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8").trim();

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
