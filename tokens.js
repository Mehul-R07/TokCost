// tokens.js — see how text is split into tokens
//
//   node tokens.js                              # the hello / " hello" / Hello / HELLO experiment
//   node tokens.js "Unity in diversity"         # any text; several arguments are compared
//   node tokens.js -f Test.txt
//   node tokens.js -e cl100k_base "भारत"         # older GPT-4 tokenizer
//
// Each token gets its own background color, so spaces that belong to a token
// show up as a colored block. A newline shows as ↵.
//
// Non-Latin scripts sometimes split one character across several tokens (a
// token is a run of UTF-8 bytes, not of letters). Those byte fragments can't
// be shown alone, so they're drawn together with a small count, e.g. मु³.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { getEncoding } from "js-tiktoken";

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    file: { type: "string", short: "f" },
    encoding: { type: "string", short: "e", default: "o200k_base" },
    ids: { type: "boolean", short: "i" }, // print the token IDs even for long text
  },
});

const enc = getEncoding(args.encoding);
const texts = args.file ? [readFileSync(args.file, "utf8")] : positionals.length ? positionals : ["hello", " hello", "Hello", "HELLO"];

const COLORS = ["\x1b[30;46m", "\x1b[30;43m", "\x1b[30;42m", "\x1b[30;45m"]; // black on cyan / yellow / green / magenta
const RESET = "\x1b[0m";
const DIM = "\x1b[2m";
const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";

console.log(`Encoding: ${args.encoding}\n`);
for (const text of texts) show(text);

function show(text) {
  const ids = enc.encode(text);
  const groups = groupTokens(ids);
  const chars = [...text].length;

  const colored = groups
    .map((g, i) => {
      const visible = g.text.replace(/\n/g, "↵\n");
      const count = g.ids.length > 1 ? String(g.ids.length).replace(/\d/g, (d) => SUP[d]) : "";
      return COLORS[i % COLORS.length] + visible + RESET + (count ? DIM + count + RESET : "");
    })
    .join("");

  console.log(`${JSON.stringify(text.length > 40 ? text.slice(0, 40) + "…" : text)}  →  ${ids.length} token${ids.length === 1 ? "" : "s"}, ${chars} chars`);
  console.log(colored);
  if (args.ids || ids.length <= 30) console.log(`${DIM}ids: [${ids.join(", ")}]${RESET}`);
  const fragments = groups.filter((g) => g.ids.length > 1).reduce((n, g) => n + g.ids.length, 0);
  if (fragments) console.log(`${DIM}${fragments} tokens are pieces of a character and are drawn merged (small number = how many).${RESET}`);
  console.log();
}

// Decode tokens one by one. A token that ends partway through a UTF-8
// character decodes to "�"; keep adding the next token until it decodes cleanly.
function groupTokens(ids) {
  const groups = [];
  let pending = [];
  for (const id of ids) {
    pending.push(id);
    const text = enc.decode(pending);
    if (!text.includes("�")) {
      groups.push({ ids: pending, text });
      pending = [];
    }
  }
  if (pending.length) groups.push({ ids: pending, text: enc.decode(pending) });
  return groups;
}
