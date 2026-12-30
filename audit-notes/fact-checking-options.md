# Fact-Checking Options for Smarty Pants & Big Board

**Goal:** Reduce factual errors, outdated claims (recent sports/awards/officeholders), and ambiguous distractors in wizard-generated and custom packs for **Smarty Pants** (`trivia/`) and **Big Board** (`quiz/`) without breaking the Cloudflare Workers free tier, party-night latency, or `isPrivate` guarantees.

---

## Comparison of Approaches

| Option | Accuracy Gain | Added Latency | Cost & Worker Budget Impact | Cloudflare Free-Tier Fit | Privacy (`isPrivate`) |
|---|---|---|---|---|---|
| **1. Live web search during generation**<br>(`web_search` tool in Anthropic / OpenAI) | **High** for recent events & niche trivia | **+5–25s** before first streamed line; breaks snappy live-fill UX | **High:** tool search fees (~$10–35 / 1k searches) + large injected search results blow up input tokens against `worker/src/limits.ts` daily buckets | **Poor:** multi-turn tool loops risk Worker wall-clock/subrequest limits; requires `/v1/generate` schema expansion & billing guardrails | **Risky:** search queries send user prompt terms to third-party search indices even when `isPrivate: true` |
| **2. Curated / bundled offline reference pools**<br>(pre-verified JSON fact banks in app) | **Very high** for covered topics; **zero** for custom/niche requests | **0 ms** (works offline in PWA) | **$0** runtime cost; increases bundle / precache size | **Excellent** (static asset on GitHub Pages, zero Worker load) | **Full** (100% local) |
| **3. Hybrid (generate now + optional verify pass)**<br>(model-only stream, then optional second pass to audit) | **Medium–High** (catches contradictions, stale records, giveaways; still no live web unless pass 2 searches) | **0 ms** on first stream; **+4–12s** only when verification runs | **2× requests/tokens** when enabled (hits the 300 req/day party cap & per-pass 60 req/day cap faster) | **Good** if pass 2 is standard `/v1/generate` (no search tool); **Medium** if pass 2 enables web search | **Preserved** if pass 2 respects `isPrivate` (blocks `OPENAI_SHARED_API_KEY` & skips web search when private) |
| **4. On-demand "Fact-check this pack" button**<br>(in pack editors, next to `🧙 Fix`) | **Medium–High** (flags uncertain, stale, or multi-answer items & proposes fixes on **both** new and existing/hand-written packs) | **0 ms** during generation; user-initiated **~5–10s** audit when wanted | **$0 when unused;** 1 request per audit, stays within `SERVER_MAX_TOKENS` (8,000) and existing token buckets | **Excellent:** uses existing `/v1/generate` SSE route with zero Worker changes needed for Phase 1 | **Full:** inherits pack `isPrivate` flag automatically (never uses shared OpenAI key; blocks any future web search when private) |

---

## Key Architecture Constraints to Keep in Mind

1. **Cloudflare Free Plan & Daily Caps (`worker/src/limits.ts`):** Party-wide cap is 300 wizard requests/day (60/pass/day) plus independent daily token buckets (`openai_shared_flagship` is only 220k tokens/day). Always-on web search or automatic double-pass verification will exhaust budgets mid-party.
2. **Privacy Split (`isPrivate`):** Private packs (`pack.private === true`) must never hit `OPENAI_SHARED_API_KEY` or an unbilled Gemini key (without `GEMINI_BILLED=on`), and must never leak custom/inside-joke prompt text into external web search logs.
3. **Host-Key & Offline Compatibility:** Phones using a direct Anthropic, OpenAI, or Gemini key (`settings.apiKey`, `settings.openaiApiKey`, `settings.geminiApiKey`) or playing offline still work cleanly if fact-checking is optional and editor-driven.
4. **Existing UI Pattern:** Both Big Board and Smarty Pants already have `🧙 Fix` (`FixCards.svelte`), which marks specific items and replaces them in place.

---

## Phased Recommendation (60-Second Approval)

- **Phase 1 — Ship now (low effort, zero Worker changes): Option 4 (On-demand "Fact-check" in pack editors) using model self-audit.**
  - Add a **"🧙 Fact-check"** action beside **"🧙 Fix"** in Smarty Pants and Big Board editors (for custom packs when `hasKey()` is true).
  - Streams a compact audit over `/v1/generate` (using the `thorough` tier, respecting `isPrivate`, capped at `SERVER_MAX_TOKENS`): flags items as `ok`, `uncertain / stale` (e.g., mutable records, "current" holders, recent years), or `wrong / ambiguous` with a 1-line reason.
  - One tap hands flagged items straight into the existing `FixCards` flow so the player can review and accept replacements before sharing.
  - Works on **existing**, **imported**, **hand-written**, and **newly conjured** packs; costs nothing when not clicked.
- **Phase 2 — Approved and implemented.** Opt-in `web_verify` checks items flagged by Fact-check
  using Anthropic (`web_search_20250305`) or OpenAI (`web_search`) for public packs (gated by
  `WEB_VERIFY=on` on the Worker).
- **Gemini status (updated for `65bfd08`):** Gemini pack generation shipped via the Interactions API
  (`src/lib/gemini.ts`, `worker/README.md`, always sending `store: false`, with unbilled keys
  restricted to public Fast requests unless `GEMINI_BILLED=on`). Gemini `google_search` web
  verification is intentionally excluded rather than deferred: Google's terms let search grounding
  results be shown only to the person who asked, whereas Party Box packs are saved and shared.
- **Skip for now:** Option 2 (bundled offline reference pools) — high maintenance burden and doesn't help the main failure mode (arbitrary custom party topics like "2024 NBA playoffs" or "our hometown").
