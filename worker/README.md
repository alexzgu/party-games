# The wizard server (magic words)

A small Cloudflare Worker that lets a friend use Fizzwick the Wizard by typing the party's
magic words where the app asks for them (Settings, or any make page), instead of opening an
invite link. The phone gets a 30-day pass. Signing and provider secrets stay on the server. Invite links
keep working as before, with their own key.

What it does:

- `POST /redeem` with `{"phrase": "..."}` checks the words against the `PARTY_PHRASES` secret and
  answers with a pass. Case, punctuation, symbols and extra spaces don't matter. Each word typed
  is its own guess, and so is the whole phrase when there are two or more words: "I aM noT!!!??
  drunk." is checked as "i am not drunk", "i", "am", "not" and "drunk", and gets in if any one
  of them is a magic word. A repeated word counts once; past 12 guesses the rest are ignored.
  A phrase of several words in the secret still works when typed whole, but never by one of its
  words.
- `POST /v1/messages` acts like the Anthropic API for cached app versions (503 without an Anthropic key): it checks the pass, allows only
  what the app sends (the models in `src/lib/wizard.ts`, plain text, at most 8,000 output
  tokens, at most 64 KB, no betas and no model fallback, so each request is one model run),
  counts the request against the daily allowance, then forwards it with the server's key
  (never following a redirect) and streams the answer back.
- `POST /v1/generate` streams a provider-neutral response from Anthropic, OpenAI or Google Gemini using the same pass.
- `/library/…` is the Community pack library (below).
- Everything else is 404. Only the published site and local dev may call it from a browser.
- It logs nothing: no words, passes, keys or request bodies.

Limits (in `src/limits.ts`; edit and redeploy to change):

| Limit | Value |
|---|---|
| Guesses checked from one try (each word, plus the whole phrase) | 12 at most |
| Guesses from one address (an IPv4 address, or an IPv6 /64) | 60 per minute |
| Guesses from everyone together | 600 per minute |
| Once those 600 are used: guesses from addresses that made none in the last minute | 100 per minute in all, at most 10 per network (IPv6 /48 or IPv4 /24) |
| Right phrases from one address | 20 per day (UTC) |
| Wizard requests, everyone together | 300 per day (UTC): a request allowance, not a money cap |
| Wizard requests from one phone's pass | 60 per day (UTC): a soft cap |
| Pass lifetime | 30 days |

Guessing the words is meant to be a party game of its own, so the guess limits sit far above
any human pace (one guess a second from one address, kept up for a whole minute) and only stop
scripts. Every guess is counted before it is checked, so a try of four words uses five (the
four words and the whole phrase); a right try gives back all of its guesses. An address with
fewer guesses left than its try holds gets only that many checked, in order (the whole phrase
first, then the words). An address past its own 60 a minute gets nothing checked until the
minute has passed. A stranger can use up everyone's 600 a minute, but a phone whose address has
made no guess in the last minute still gets its words checked, out of a separate 100 a minute
(at most 10 from one network, so a try of four words uses five of that network's ten); right
words given that way are given back too. The wait the server gives is when a limit that applies
to that address opens again, at most a minute.

At the maximum, everyone together can try 700 guesses a minute, about a million a day; packing
many words into one try gains a script nothing, since each word is a guess. Because each word
is checked on its own, a magic word that is a single word is found by a script within hours;
the owner accepts that for a one-day party (change the words after it, or use a phrase of two
or three random words, typed whole, if they must hold for longer). Guessing at that rate would
also use up the free Cloudflare plan's daily Durable Object allowance, which stops the wizard
until the next UTC day; the owner accepts that too.

Phrase strength at about a million guesses a day: every word of a 100,000-word dictionary falls
within hours, a common word much sooner; two dice words typed whole (about 60 million phrases)
take up to about two months; three (about 470 billion) over a thousand years.

The per-phone cap is soft: saying the words again gives a fresh pass with a fresh 60, which is
why right phrases are capped per address and the party-wide 300 limits requests. A party on one
Wi-Fi shares one address, hence the room for 20.

Both generation routes also reserve `ceil(raw request bytes / 4) + max_tokens` before making an
upstream call. The per-UTC-day token buckets are independent:

| Bucket | Token allowance |
|---|---:|
| `anthropic` (both generation routes) | 3,600,000 |
| `openai_flagship` | 500,000 |
| `openai_mini` | 4,000,000 |
| `openai_shared_flagship` | 220,000 |
| `openai_shared_mini` | 2,200,000 |
| `gemini` (each request reserves 2,048 more, for its thinking) | 3,600,000 |

A request that cannot fit an eligible bucket returns 429 with `x-wizard-reason: party`. The
reservation is refunded along with the request slot for an upstream 4xx or 529, on its original
UTC day only. Successful or interrupted streams, connection failures, redirects, and other 5xx
responses keep their reservations. Provider-reported usage does not reconcile the estimate. This
is neither an exact tokenizer nor a guarantee of free traffic or a dollar cap. Use provider-side
spending controls and review usage, especially if a project is used outside this Worker.

Refused guesses and requests write nothing to the counters' storage. On the free plan,
Cloudflare caps a whole account's Worker requests (100,000 a day) and Durable Object requests
and writes per day, resetting at 00:00 UTC; someone sending that much traffic stops the wizard
for everyone until then, passes included. Nothing in the Worker prevents that; the Workers
Paid plan, or turning the wizard off, does.

## Provider-neutral generation

For `POST /v1/generate`, send a magic-words pass in `Authorization: Bearer <pass>` or `x-api-key`. The JSON body is at most
64 KiB and accepts only these fields: `tier` (required, `fast` or `thorough`), `provider` (optional,
`auto`, `anthropic`, `openai` or `gemini`), `private` (optional boolean), `system` (optional plain string),
`messages` (1–8 `{role, content}` turns, with `user` or `assistant` and string content),
`max_tokens` (1–8,000), `stream` (must be true), and optional `web: { max_searches }`.

Web verification is off by default. Set `WEB_VERIFY=on` to enable it. Web requests require
`private: false`, a non-shared key and at most 3,000 output tokens. `LIMITS.web` allows
1–3 searches per request, 150 per UTC day for the party and 15 per UTC day per pass.
`x-wizard-web-left` gives the smaller remaining allowance after reserving the requested searches.
`x-wizard-reason` is `web_off` when disabled, `web_private` unless explicitly public, or
`web` when the requested searches exceed the remaining daily allowance.

Auto tries the configured `DEFAULT_PROVIDER` first, then the others in the order Anthropic, OpenAI,
Gemini. Within OpenAI, only non-web requests explicitly marked `private: false` try the shared key first,
then the regular key; omitting `private` fails closed to `private: true`.
An exhausted bucket falls through to the next eligible key or provider without spending a
request slot. On `/v1/generate`, pre-stream provider failures (401, 403, 429, 500, 502, 503, 529,
or a network error) refund the reservation and fail over to the next eligible target in order;
an explicit provider choice stays within that provider, and upstream 400 returns a sanitized 400
without failing over (except Gemini's 400 for a wrong key or missing billing, which counts as 403).

Set `private: true` (or omit `private`) **before generation** for content that must never use the
shared-traffic project. It can use only a non-shared provider key. If the selected provider has no
eligible key, the Worker returns 503 (with `x-wizard-reason: provider` for an explicit choice). `OPENAI_SHARED_API_KEY` and `OPENAI_API_KEY` **must come
from two separate OpenAI projects** (one with data sharing enabled, one with data sharing
disabled), because the Worker can only verify that the two key strings are distinct. Provider
selection does not publish anything to Community.

Anthropic uses `claude-sonnet-5-5` or `claude-opus-5-5` with low effort. OpenAI defaults to
`gpt-5.4-mini` or `gpt-5.4` and uses the mini bucket for model names with a `mini` component,
otherwise the flagship bucket. Gemini uses the Interactions API with `store: false`: `gemini-helium`
for Fast, and `gemini-4-neon` for Thorough. Google offers Neon only to projects with billing and
may use what a free key is sent to improve its products, so unless `GEMINI_BILLED=on` a Gemini key
serves only `private: false` requests and always runs the Fast model. It never takes web checks
(Google's terms do not allow saving or sharing its search results). Successful responses stream SSE events: `delta` carries
`{"text":"..."}`, `done` carries `{"stop":"done"}`, `{"stop":"cut"}`, or `{"stop":"refusal"}`,
and `error` carries a generic `{"message":"..."}` without upstream details. The response exposes
`x-wizard-provider` and, only for the shared OpenAI key or an unbilled Gemini key, `x-wizard-shared: 1`. Upstream 401/403 become
502 so the client does not discard a valid party pass.

## The Community library

Packs saved with Community sharing enabled can be published here with a pass, and a player can
share any of their own packs by hand from its editor (with a pass, through the same publish
route); anyone can browse them, preview one and import it; starring needs a pass. They are kept for good, in a second
SQLite-backed Durable Object, `Library` (`src/libraryObject.ts`, migration `v2`). It stores each pack's game, name, description, item count, items,
times, stars, a hidden flag and the sharing phone's username (when it sent a good one), plus a one-way label of the pass that published it and that
phone's id for the pack (so an "Add more" updates the same entry); stars are kept as
(pack, pass label) pairs, one per pass per pack. Nothing else about the phone is stored.

| Route | Who | What |
|---|---|---|
| `POST /library/packs` | pass | Publish `{game, name, blurb, localId, items, extra, username, cover}`, or update the entry this pass made with that `localId`. Other fields are ignored. `game`: forehead, dial, gibberish, quick, quiz, taboo, snark, brawl, hand, sketch, rather, trivia or likely (`LIBRARY.games` in `src/library.ts`); name 1–60 characters, description up to 140; items rebuilt from that game's own fields only (`src/lib/libraryShape.ts`, shared with the app; anything else is dropped), at most 400 (Big Board: 8 categories of 10 tiles) and 64 KB with `extra` (a Heads Down. icon, kept only when it is exactly one character of at most 32 UTF-16 units, `src/lib/icon.ts`; Snark Tank stock answers for its own prompts and finals of exactly three house lines, both checked). A broken item is a 400. `username` is optional: control and invisible characters dropped, spaces collapsed and trimmed, then kept only when 1–24 characters (`src/lib/usernameShape.ts`, shared with the app); anything else (missing, not text, too long, empty) is dropped, never a reason to refuse the pack. `cover` is optional the same way: a palette and pattern the app knows and one to three emojis (`src/lib/coverShape.ts`, shared with the app); an update without one takes it off. An update stores the username it was sent with. |
| `GET /library/packs?game=&q=&sort=stars\|new&page=` | anyone | 30 a page, hidden packs left out: id, game, name, description, count, stars, times, `username` and `cover` (only on packs that have one), and `more`. `q` matches the name or description (never the username) (any case, plain text), looking through the first 2,000 packs of the order; pages stop at 100. Searches are rate-limited (below). Most stars first, newest among equals; `sort=new` newest first. With a pass, each pack also says whether that pass starred it. |
| `GET /library/catalog?game=<id>` | anyone | Up to 400 visible packs for one supported game (`LIBRARY.catalogMax`), as listed by `/library/packs` plus each one's `sketch` (up to 32 numbers standing for its items, `src/lib/packSketch.ts`), so the app can rank packs and spot near-copies without the items; and `more`. Most stars first, then newest, then id. |
| `GET /library/packs/:id` | anyone | The whole pack, for preview and import, with its `username` when it has one. |
| `POST` / `DELETE /library/packs/:id/star` | pass | Star it, or take the star back; answers the new count. The same vote again writes nothing and costs nothing; real changes are rate-limited (below). |
| `GET /library/export?after=` | anyone | Every pack not hidden, with its items (and username, when it has one), for your backups (everything in it is public anyway), 16 a page in the order they were first shared: `{"packs": [...], "next": "<cursor>"}`; ask again with `after=<next>` until `next` is `null`. A page stays near 1 MB at most. |
| `GET /library/admin/dump?table=packs&after=` | `LIBRARY_ADMIN` bearer token | Raw SQLite rows as `{table, rows, next}`. Only `packs` (50 per page, including hidden packs and owners) and `stars` (200 per page, including voter labels) are allowed. Pass `next` unchanged as `after` until it is null. Never cached. |
| `POST /library/packs/:id/hide` | `LIBRARY_ADMIN` | Body with `{"hidden": true}`, or `{"hidden": false}` to show it again. A missing or non-boolean `hidden` changes nothing (over 256 bytes: 413). |

The 13 shareable games are Heads Down. (`forehead`), Spectrum (`dial`), Inn Co Hear Ant
(`gibberish`), Brain Freeze (`quick`), Big Board (`quiz`), Don't Say It (`taboo`), Snark Tank
(`snark`), Doodle Brawl (`brawl`), Bad Hand (`hand`), Sketchy (`sketch`), Would You Rather
(`rather`), Smarty Pants (`trivia`), and Most Likely To (`likely`).

**Caching.** Anonymous, non-search list reads (`q` empty) and `/library/catalog` (strictly
unpersonalized, so cached for all callers) are served through two caches, keyed by a canonical
URL with no credential or Origin headers (CORS is added per request, never stored):

1. **The isolate cache** (`src/readCache.ts`): each Worker isolate keeps up to 256 entries
   (4 MB) for 30 seconds, least recently used dropped first. A hit costs no Library object
   request at all. A publish, star or hide clears it in the isolate that handled the write;
   other isolates' copies expire within 30 seconds.
2. **Cloudflare's edge cache** (`caches.default`): lists `public, max-age=60`, catalogs
   `public, max-age=60, s-maxage=300`. This works **only on a custom domain** routed to the
   Worker. On a `*.workers.dev` address the edge cache stores nothing, so the server skips it
   there entirely (no lookups, puts or purges) and relies on the isolate cache. Hiding or
   unhiding a pack purges that game's catalog edge entry (custom domain only); other entries
   expire on their own.

Search queries (`q` non-empty) and list requests carrying either credential header bypass both
caches and return `no-store`. Writes return `no-store`. Direct pack reads and exports are not
cached.

**Limits.** Past any of these the server answers 429 with `Retry-After`,
`x-wizard-reason: library` and a message saying which limit it was.

| What | Per | Everyone together |
|---|---|---|
| Publishes (new or updated) | 40 per pass per UTC day | 600 per UTC day |
| Star changes (a new star or one taken back; the same vote again is free, an unknown pack is a 404 first) | 200 per pass per UTC day | 5,000 per UTC day |
| Searches (`?q=`) | 40 per address per minute | 1,000 per UTC day |

The numbers live in `LIBRARY` in `src/library.ts`. Daily counts are kept in the Library
object's SQLite (`publishes` and `quotas` tables; earlier days are deleted). A search is counted
before any pack is read. The per-address search window is kept in memory only (a restart forgets
at most a minute of it), and everyone's daily search count is written every 10 searches
(`searchFlushEvery`), so a restart loses fewer than 10. An address is a one-way label of the
client IP (an IPv4 address or IPv6 /64, `src/address.ts`), never the IP itself. A pass label is
per pass, so a friend who says the words again gets a new one (and their next "Add more" starts
a new entry); the 20 passes a day per address keep that bounded, and the same holds for stars.

**Indexes.** Lists and catalogs for one game read in order from `packs_by_stars_id` /
`packs_by_new_id`, and the export from `packs_by_export`, so none sorts in a temporary B-tree
(`src/libraryObject.test.ts` checks each plan). The object builds new indexes and drops the
older `packs_by_stars` / `packs_by_new` when it wakes; no migration step is needed.

**Backups.** The export comes a page at a time. `scripts/library-backup.mjs` follows every
page's `next` cursor and writes one file, `{"exportedAt", "base", "packs": [...]}`; from the repo
root, in your own terminal (Node 18 or later):

```sh
node worker/scripts/library-backup.mjs https://<the server's address> > partybox-library-$(date +%F).json
```

It tries a network error or a 5xx again up to 3 times, and stops with exit code 1 (writing
nothing to stdout) on a 4xx, a page or pack of the wrong shape, or a cursor it has already seen.

**Admin backup.** Add `--admin` to the command above with an HTTPS server address and
`LIBRARY_ADMIN` set in your environment (never as an argument). The result is
`{exportedAt, base, admin: true, packs, stars}`. Pack `items` and `extra` are stored JSON
strings in this dump, not parsed values. Keep this file private. The pages read live data,
not a point-in-time snapshot.

**Daily automatic backup.** `.github/workflows/library-backup.yml` runs the same script every day
at 04:23 UTC (and on demand from the Actions tab) and keeps the file as a workflow artifact for
90 days. It does nothing until you set the repository **variable** (not a secret: the export is
public) `WIZARD_SERVER` to the server's address, e.g. `https://party-wizard.example.workers.dev`,
under Settings → Secrets and variables → Actions → Variables. Download a backup from the run's
summary page under Artifacts.

**Hiding a pack.** Hiding is off until you add the optional secret `LIBRARY_ADMIN`: in
`~/Projects/party_games/worker`, run `npx wrangler@4.165.0 secret put LIBRARY_ADMIN` and type a
long random value (one word, no spaces; your password manager can make one) when it asks. Keep it
in your password manager; never paste it into a chat. Then, in your own terminal, with the pack's
id (from the export):

```sh
bash -c 'IFS= read -rsp "LIBRARY_ADMIN: " s; echo; printf "Authorization: Bearer %s\n" "$s" |
  curl -s -H @- -d "{\"hidden\": true}" "https://SERVER/library/packs/PACK/hide"'
```

Put the server's address for SERVER and the pack's id for PACK. It asks for the secret without showing it, so it stays out of the shell history and the list of running commands.
Put `{\"hidden\": false}` there instead to show it again. Without the secret, every hide is refused. A hidden
pack disappears immediately from the preview and export, then from cached lists and catalogs
as they expire. It stays hidden when its phone updates it.

## Setting it up (the owner, once)

No secret ever goes into this repo or to an AI chat. You type them into Cloudflare yourself.

1. **Cloudflare account.** Sign up free at <https://dash.cloudflare.com/sign-up>. The free
   Workers plan is enough.
2. **For Anthropic, use a separate key with a spending cap.** In the Claude Console
   (<https://platform.claude.com>): Settings → Workspaces → Create workspace (e.g. "Party Box
   wizard"). Open that workspace's limits and set a monthly spend limit you are happy to lose
   (e.g. $10). Then Settings → API keys → Create key, and pick that workspace. Copy the key into
   your password manager; don't paste it into any chat. Use this key only here, never in an
   invite link, so the server's limits can't be bypassed with it.
3. **Deploy the server.** In your own terminal:

   ```sh
   cd ~/Projects/party_games/worker
   npx wrangler@4.165.0 login
   npx wrangler@4.165.0 deploy
   ```

   It prints the server's address, like `https://jerkbox-wizard.<your-name>.workers.dev`.
4. **Configure secrets and provider settings.** In the Cloudflare dashboard: Workers & Pages → `jerkbox-wizard` →
   Settings → Variables and Secrets → Add. Choose type **Secret** each time:
   - `SESSION_SECRET`: a long random signing secret for passes and phrase IDs. If unset, the
     Worker falls back to `ANTHROPIC_API_KEY` for compatibility, never an OpenAI key.
   - `ANTHROPIC_API_KEY`: optional key from step 2, required to support cached apps using
     `/v1/messages`.
   - `OPENAI_API_KEY`: optional OpenAI key from a project with data sharing disabled (must be a
     **separate OpenAI project** from `OPENAI_SHARED_API_KEY`, since the Worker can only verify
     they are distinct key strings).
   - `OPENAI_SHARED_API_KEY`: optional key from a separate OpenAI project enrolled in complimentary
     shared-traffic tokens. Prompts sent through it are shared with OpenAI for training or
     evaluation. Leave it unset if that is not acceptable.
   - `GEMINI_API_KEY`: optional key from [Google AI Studio](https://aistudio.google.com/apikey). On a
     free key, Google may use and review what is sent, so only public packs go to it. If its Google
     project has billing, also add the plain variable `GEMINI_BILLED` = `on`. Google's terms: 18 and
     over only, and for people in the EEA, Switzerland or the UK only with billing on.
   - `PARTY_PHRASES`: the magic words, one per line, or several on one line separated by commas (see below). A single word works: it matches any one word a friend types. Case and punctuation don't matter.

   Optional plain variables: `DEFAULT_PROVIDER` (`anthropic`, `openai` or `gemini`),
   `OPENAI_MODEL_FAST`, `OPENAI_MODEL_THOROUGH`, `GEMINI_BILLED`, `GEMINI_MODEL_FAST` and
   `GEMINI_MODEL_THOROUGH`.

   Save and deploy. (Or in your own terminal: `npx wrangler@4.165.0 secret put ANTHROPIC_API_KEY`,
   which asks for the value without showing it. The phrase list has several lines, so the
   dashboard is easier for that one.)
5. **Tell the app where the server is.** Put the address from step 3 (no slash at the end) in
   `WIZARD_SERVER` in `src/site.config.ts` (or build with `VITE_WIZARD_SERVER` set), or tell a chat the address and ask it to do it,
   then push. The address is not secret. While it is empty, the app asks for no magic words: the box only takes the host's own key.

## Choosing the magic words

Single words are the easy party choice: a friend gets in by saying any sentence with one of them
in it. They are also easy for a script to find (see above). For words that must hold longer:

- Use dice and the EFF large word list
  (<https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt>): roll five dice, read them as
  a five-digit number, and take that word. Do it 3 times for a phrase (4 if it will travel far),
  e.g. the made-up example "otter velvet lantern".
- Don't invent words, use lyrics or inside jokes: those are what a guesser tries first.
- Keep to a few phrases: each extra one is another chance for a guesser.
- Share them in person or privately. Never put them in a link, a screenshot or a chat with an AI.

## Changing or removing words

Edit `PARTY_PHRASES` in the dashboard (Variables and Secrets → edit → save and deploy). Phones
that came in with a removed phrase stop working on their next request and are told "The magic
words have changed. Ask the host for the new ones." A pass older than 30 days gets "Fizzwick's
pass expired. Say the magic words again." Changing the effective signing
secret ends all existing passes, whether that means setting or rotating `SESSION_SECRET` or
rotating the fallback Anthropic key. Phones must say the words again. The new pass has a new
Community identity, so it does not inherit old stars or ownership. When `SESSION_SECRET` is
set, rotating either provider key does not affect passes. If a migration must preserve existing
passes, keeping exactly the prior signing material preserves the HMAC keys. A fresh independent
secret is preferred when a one-time redemption is acceptable.

## When the app changes

The legacy Messages route takes its model list and token cap from `src/lib/wizard.ts` when it is
deployed. After those change (e.g. a new effort level), run `npx wrangler@4.165.0 deploy` again
from this folder, or the new choice gets "That model is not available here."

Usernames on Community packs need a deploy from after they were added; either order is safe.
The live server ignores fields it does not know, so the new app's `username` is simply not kept
until then (its packs show no name). The new server, on its first request, adds a `username`
column to the stored packs (no migration step to run; existing packs get none) and takes packs
from older apps, which send no username, as before; older apps ignore the username in listings.

The app's "For you" order works best with a deploy from after sketches were added. The new server,
on its first request, adds a `sketch` column and works it out for the packs it has (the newest 1,000);
until then the app gets at most 150 packs and tells near-copies by their names only.

The Community library exists only once a deploy that includes it has run (it creates the
`Library` object, migration `v2`). Until then the app's Community list says the library is
having trouble, and each wizard pack saved through a pass leaves the note "Couldn't share to the
library".

If you open the dev site from a phone on your Wi-Fi (`http://192.168.x.x:5173`), add that
address to `ALLOWED_ORIGINS` in `wrangler.toml` and redeploy.

## For developers

- Code: `src/index.ts` (routes), `pass.ts` (checking a pass), `library.ts` (what a shared pack
  may hold, list requests), `libraryRoutes.ts` (the `/library` routes), `readCache.ts` (the isolate
  cache of public library reads), `libraryObject.ts` (the Durable Object storing packs, stars and
  daily quotas in SQLite), `phrase.ts` (normalising, splitting a try into guesses, matching), `token.ts`, `validate.ts`, `http.ts` (CORS,
  errors), `address.ts` (which address and network a guess counts against, from
  `cf-connecting-ip`, stored only as one-way labels), `limits.ts` (pure counters and sliding windows),
  `providers.ts` (provider selection, adapters and SSE normalization), and `limitsObject.ts`
  (Durable Object storing counters with atomic check-and-count).
- `scripts/library-backup.mjs` backs up the library's export (above); `.github/workflows/library-backup.yml` runs it daily.
- Checks from the repo root: `npm run worker:check` (types) and `npm test` (the worker's tests
  run with the app's, against a fake env, fake key and fake phrases, with no network; the
  library runs on Node's own in-memory SQLite in place of the Durable Object's).
- The phone uses the Anthropic SDK with this server as `baseURL`. SDK 1.10 sends the pass as
  `Authorization: Bearer <pass>`; `x-api-key` is accepted too. The server forwards with
  `x-api-key: <server key>` and drops the phone's pass.
- On 401 and 429 from its own checks the server sets `x-wizard-reason` (401: `expired`,
  `revoked`, `invalid`; 429: `guesses`, `redeems`, `phone`, `party`, `library`) so the app can say which
  it was. A 429 from an upstream provider carries no reason header, and the app says Fizzwick is
  busy, not that the allowance is used up. Only `revoked`
  means the words changed; `invalid` (a pass signed with a replaced key, or junk) and `expired`
  mean "say the words again".
- Anything that fails unexpectedly (the Durable Object, say) is answered with a JSON 500 that
  carries the usual CORS headers and `x-wizard-reason: server` and no details, so the phone says
  "Fizzwick's tower is having trouble. Try again in a little while." instead of blaming its
  internet connection.
