// grantha.js — loads Grantha, an open Sanskrit + English BPE tokenizer
// (https://github.com/GranthaLLM/tokenizer, Apache 2.0), through
// @huggingface/tokenizers. The first load downloads tokenizer.json (~19 MB)
// into .cache/grantha/ (git-ignored).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Tokenizer } from "@huggingface/tokenizers";

const URL_BASE = "https://raw.githubusercontent.com/GranthaLLM/tokenizer/main/release/hf/";
const CACHE = new URL("./.cache/grantha/", import.meta.url);
const FILES = ["tokenizer.json", "tokenizer_config.json"];

export function isGranthaCached() {
  return FILES.every((name) => existsSync(new URL(name, CACHE)));
}

export async function loadGrantha() {
  mkdirSync(CACHE, { recursive: true });
  const files = {};
  for (const name of FILES) {
    const path = new URL(name, CACHE);
    if (!existsSync(path)) {
      console.log(`Downloading Grantha ${name}…`);
      const res = await fetch(URL_BASE + name);
      if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} for ${name}`);
      writeFileSync(path, await res.text());
    }
    files[name] = JSON.parse(readFileSync(path, "utf8"));
  }
  return new Tokenizer(files["tokenizer.json"], files["tokenizer_config.json"]);
}
