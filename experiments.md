# Session 2: token experiments

Run on 2026-12-18 with `node experiments.js --write`. Tokens = o200k_base; cl100k = older GPT-4 tokenizer.

| Input | Chars | Bytes | Tokens | Chars/tok | cl100k |
|---|---:|---:|---:|---:|---:|
| Paragraph in English | 445 | 449 | 88 | 5.06 | 90 |
| Same paragraph in Hindi | 403 | 1039 | 119 | 3.39 | 407 |
| Same paragraph in Gujarati | 384 | 996 | 144 | 2.67 | 625 |
| Same paragraph in Hinglish (Latin script) | 476 | 476 | 160 | 2.98 | 173 |
| Data as pretty JSON | 141 | 141 | 52 | 2.71 | 53 |
| Same data as minified JSON | 102 | 102 | 30 | 3.40 | 30 |
| A JS function | 155 | 155 | 42 | 3.69 | 40 |
| 1234567890 | 10 | 10 | 4 | 2.50 | 4 |
| one two three … zero | 49 | 49 | 10 | 4.90 | 10 |
| 1,234,567,890 | 13 | 13 | 7 | 1.86 | 7 |

## What I noticed

### Session 1: same word, different tokens

- `hello` → 1 token (24912), ` hello` → 1 token (40617), `Hello` → 1 token (13225), `HELLO` → 2 tokens (`HEL` + `LO`).
- The leading space is part of the token, so a word in the middle of a sentence is a different token from the same word at the start.
- A change in capitalization means different bytes, so a different token. `HELLO` is rare in training text, so it never got its own token.

### Session 2: forms and languages

- For the same meaning, Hindi takes 1.35× and Gujarati 1.64× the tokens of English. Devanagari and Gujarati characters are 3 UTF-8 bytes each, while English letters are 1.
- The older GPT-4 tokenizer (cl100k) is far worse: Gujarati takes 625 tokens vs 144 on o200k, about 7× English. It often fell back to raw bytes, so one character became 2 tokens.
- Hinglish (160) costs *more* than real Hindi (119), even in Latin letters. Romanized Hindi has no standard spelling, and the Latin-letter part of the vocabulary is mostly spent on English words, so Hindi words get split into English fragments.
- Minified JSON saves 42% vs pretty JSON (52 → 30), because indentation and newlines are tokens too.
- Numbers are cut into 3-digit chunks: `1234567890` → `123|456|789|0` (4 tokens). Commas make it worse: `1,234,567,890` is 7 tokens.

### Fertility: tokens per word (`node experiments.js --fertility`)

| Sample | Words | cl100k | o200k | Grantha |
|---|---:|---:|---:|---:|
| English | 71 | 1.27 | 1.24 | 1.13 |
| Hindi | 80 | 5.09 | 1.49 | 1.50 |
| Gujarati | 66 | 9.47 | 2.18 | 5.91 |
| Hinglish | 81 | 2.14 | 1.98 | 2.17 |

- On cl100k a Gujarati word is cut into about **9.5 pieces**, usually raw bytes. On o200k it's about 2.2. That's the vocabulary upgrade, in one number.
- Hindi went from 5.1 to 1.5 tokens per word between the two OpenAI tokenizers. It's now close to English (1.24).
- Grantha (Sanskrit + English only) handles Hindi as well as o200k does, because both are written in Devanagari, but it drops Gujarati back to almost cl100k levels (5.9).
- Hinglish stays at about 2 on every tokenizer. None of them has learned romanized Hindi words.
- Fertility and cost aren't the same thing. The same meaning takes a different number of words in each language (Hindi 80, Gujarati 66, English 71). Use total tokens for cost, and tokens per word for how well a tokenizer keeps words whole.

### Session 4: provider counts (Gemini, free countTokens)

The **overhead** is the fixed formatting tokens added to every message. The **text ratio** is the provider's count of the text itself compared with OpenAI's o200k count.

| Sample | o200k | Gemini 3.x real (ratio) | Gemini 4 real (ratio) |
|---|---:|---:|---:|
| English | 88 | 93 (×1.05) | 126 (×1.05) |
| Hindi | 119 | 101 (×0.84) | 142 (×0.91) |
| Gujarati | 144 | 148 (×1.02) | 203 (×1.17) |

- The overhead stays the same whatever the text: **1 token on Gemini 3.x, 34 on Gemini 4**. On short prompts, Gemini 4's 34 tokens are most of the gap.
- The text ratio depends on the language. An estimate can be within 5% only per model family **and** per language. Gemini 3 overcounts Hindi by 18% if you use the English ratio.
- Gemini 4 splits English exactly like Gemini 3 but splits Hindi and Gujarati differently, so it uses a new tokenizer.
- Gujarati costs the most everywhere, but how much more than Hindi depends on the model: about 21% on OpenAI, 47% on Gemini 3.x and 56% on Gemini 4.
- (English shows 93 here vs 92 earlier because samples/english.txt ends with a newline, which verify.js counts as a token.)
- Claude: not checked yet, because the account needs credit even for the free count_tokens endpoint.

### Session 4: one live call (gemini-3.8-flash)

`node verify.js -f samples/english.txt -m gemini-3.8-flash --live -o 100` cost about $0.0004.

| | Estimate | Real (`usage` field) |
|---|---:|---:|
| Input tokens | 88 | 93 (−5.4%) |
| Output tokens | 100 (the cap) | 96, of which **93 thinking** |
| Cost | $0.000441 | $0.000430 |

- The real input (93) is identical to the free `countTokens` result, so the free endpoint is a valid stand-in for checking input.
- **Thinking tokens are hidden output.** The model spent 93 of the 100-token budget reasoning. The visible answer was only 3 tokens and was cut off. Thinking is billed at the output rate ($3.75/M here vs $0.75/M input) but never shown.
- So for a thinking model, "expected output" = answer + reasoning, and the reasoning can be many times the answer. cost.js under-quotes thinking models because it only asks for the answer length.
- The costs matched within 2.5% only because the output was capped. Without the cap, the real cost would have been well above the estimate.

### Why: how tokenizers are built (BPE)

1. Start with the 256 single bytes as tokens.
2. Find the pair of tokens that appears together most often in the training text, and merge it into a new token (`t`+`h` → `th` → ` the` …).
3. Repeat until the vocabulary is full (about 100k tokens for cl100k, 200k for o200k).

- Languages that make up more of the training text get more merges, so whole words and word pieces become single tokens and their text needs fewer tokens. Languages with little data stay split into small pieces.
- The vocabulary size is fixed, so languages compete for it. The data mix is a design choice, and each provider makes it differently. That's why Gemini 3 handles Hindi better than OpenAI does.
- "Optimal" only means "compresses the training text well", not "follows meaning" (`HEL` + `LO`).
- The tokenizer is trained before the model and separately from it. It only counts byte pairs and doesn't understand the language.
- Result: the same sentence costs more for a Gujarati speaker than for an English speaker on most models, because billing is per token.

### More background (from my reading: *LLM Tokenizers and Sanskrit Efficiency*)

**What the "100k" and "200k" in the names mean.** It's the vocabulary size.

| Encoding | Vocabulary | Used by |
|---|---|---|
| r50k_base / p50k_base | ~50k | GPT-3, Codex |
| cl100k_base | ~100k (100,277 entries: 100,256 BPE tokens + special tokens) | GPT-3.5, GPT-4 |
| o200k_base | ~200k | GPT-4o and newer, which is what TokCost uses |

OpenAI doubled the vocabulary in o200k mainly to add subwords for languages other than English. That explains my Gujarati result: 625 tokens on cl100k vs 144 on o200k.

**Byte-level BPE never fails, it just gets expensive.** The base vocabulary is the 256 raw UTF-8 bytes, so any script or emoji can be encoded without an "unknown" token. The cost is that a script with few learned merges falls back to 2–3 byte tokens per character. These are the `²` fragments that `tokens.js` shows for cl100k.
- The reading says Hindi and Gujarati take 3–4× the English tokens on cl100k. My paragraph measured worse: Hindi 4.5× (407 vs 90) and Gujarati 6.9× (625 vs 90).

**Special tokens connect to Session 4.** Tokenizers reserve control tokens such as `<|endoftext|>` and the fill-in-the-middle tokens. js-tiktoken refuses to encode `<|endoftext|>` from plain text unless you allow it, and when allowed it's 1 token. Chat APIs wrap every message in tokens like these (role markers, start and end of message). Those are part of the fixed **overhead** that verify.js measures, and you can't see them in the raw text.

**A tokenizer is not an LLM.**

| | Tokenizer | LLM |
|---|---|---|
| What it is | Lookup table + regex splitting rules | Neural network with billions of parameters |
| How it works | Counts frequencies mechanically | Predicts the next token from context |
| Size | A few MB | Tens to hundreds of GB |
| Behavior | 100% deterministic | Probabilistic |
| Lifecycle | Trained first, then frozen | Trained second, on the frozen tokenizer's IDs |

Because the tokenizer is deterministic, TokCost's count is *exact* for OpenAI models on plain text. All the error comes from other tokenizers and from hidden formatting.

**Sanskrit: "good for AI" vs "expensive in tokens".**
- The "good for AI" claim comes from 1980s rule-based AI (Rick Briggs, NASA, 1985). Pāṇini's grammar (~4,000 rules, ~2,000 roots or *dhātus*) is unambiguous and works almost like a compiler.
- Modern statistical tokenizers have trouble with it because of:
  - Too little Sanskrit in the training data
  - *Sandhi*: words merge and change spelling (Deva + Ālaya = Devālaya)
  - Heavy inflection: one root takes dozens of endings
- A tokenizer trained **only** on Sanskrit (100 MB–1 GB of classical texts is enough for a tokenizer) reportedly reaches about 2× compression over English:
  - No filler words
  - Compounds (*samāsa*), e.g. *Rājapuruṣaḥ* = "the king's man"
  - Regular roots plus prefixes and suffixes
- Training a reasoning LLM, by contrast, needs terabytes of text. That's the real bottleneck.

I checked this with TokCost's tokenizers:

| Text | Words | cl100k | o200k |
|---|---:|---:|---:|
| He is going to the village. | 6 | 7 | 7 |
| सः ग्रामं गच्छति। (Sanskrit) | 3 | 19 | 8 |
| Saḥ grāmaṃ gacchati. (romanized) | 3 | 15 | 10 |
| वह गाँव जा रहा है। (Hindi) | 5 | 21 | 7 |
| the king's man | 3 | 4 | 4 |
| राजपुरुषः | 1 | 11 | 4 |

Half the words doesn't mean half the tokens on general-purpose tokenizers. Sanskrit still costs about the same as English, or more. The ~2× advantage needs a tokenizer built for Sanskrit.

**Testing it with a Sanskrit tokenizer (`node sanskrit.js`).** [Grantha](https://github.com/GranthaLLM/tokenizer) is an open BPE tokenizer (Apache 2.0) with a 128k vocabulary, trained only on Sanskrit and English. I compared it with o200k on 7 Sanskrit lines and their English translations. As a check, Grantha's README example verse gives 29 tokens here too.

| Pair (Sanskrit vs English) | o200k | Grantha |
|---|---:|---:|
| सः ग्रामं गच्छति। / He is going to the village. | 8 vs 7 | 4 vs 6 |
| राजपुरुषः / the king's man | 4 vs 4 | 2 vs 3 |
| सत्यमेव जयते। / Truth alone triumphs. | 7 vs 5 | 3 vs 4 |
| वसुधैव कुटुम्बकम्। / The whole world is one family. | 12 vs 7 | 4 vs 6 |
| विद्या ददाति विनयम्। / Knowledge gives humility. | 10 vs 4 | 4 vs 4 |
| Gita 2.47 (कर्मण्येवाधिकारस्ते…) / translation | 38 vs 34 | 20 vs 32 |
| Madhva verse (नारायणं निखिल…) / translation | 56 vs 53 | 29 vs 51 |
| **All pairs: Sanskrit ÷ English** | **1.18×** | **0.62×** |

- With a tokenizer built for Sanskrit, the claim holds: Sanskrit needed about 40% fewer tokens than English, close to the "about half" from the reading. On o200k the same Sanskrit costs 18% *more* than English.
- Grantha didn't make English worse. My English paragraph is 80 tokens on Grantha vs 88 on o200k.
- Specializing has a cost. On my Session 2 paragraphs:
  - Hindi: 120 on Grantha vs 119 on o200k. Same Devanagari script, so no loss.
  - Gujarati: **390 vs 144**. It has almost no merges in Grantha, so it falls back to raw bytes, about 2.7× worse. This is "the vocabulary is fixed, so languages compete for it", measured.
- Caveat: my pairs are short, famous, compound-heavy lines that Grantha has probably seen in training, and the English translations are wordy. On a large benchmark of modern sentences (FLORES), Grantha's own README reports Sanskrit at **1.27×** English. Sanskrit's advantage depends on the kind of text: classical verse gains, modern prose doesn't.

**How open models get better at Indian languages: vocabulary merging.** Examples are Airavata, OpenHathi and Tamil-Llama, which were built on Llama and Mistral.
1. Train a small BPE tokenizer (about 20k tokens) on the target language.
2. Keep only the tokens the base tokenizer doesn't already have.
3. Add them to the vocabulary and enlarge the model's embedding tables.
4. Continue pre-training on a mix of both languages so the new tokens learn their meaning.

Gains and costs:
- **Gain:** Indic text needs 2–4× fewer tokens, so generation is faster and more text fits in the context window.
- **Cost:** the bigger embedding table uses more GPU memory, even for English text.
- **Cost:** rare new tokens can stay under-trained and cause errors such as hallucinations.

Frontier models (o200k, Gemma's ~256k vocabulary) skip merging. They oversample non-English text when the tokenizer is first trained. That's the "data mix is a design choice" point above, and it fits my Gemini results: Gemini 3 compresses Hindi better than OpenAI does.
