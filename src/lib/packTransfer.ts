import { FORMAT, HEAD_BYTES, MAX_FILE_BYTES, MAX_PACKS, NOT_A_PACK_FILE, packHeaderProblem, tooBigMessage, listFields, sanitizeTransferPack, type TransferPack } from './packfile';
import { MAX_LEVELS } from '../games/quiz/board';
import { CSV_META_HEADERS, CSV_PAYLOAD_HEADERS } from './packExport';
import { parseDelimited, sniffDelimiter, unescapeSpreadsheetCell } from './packDelimited';
import { decodeMdValue, parseMarkdownTable, splitPackSections, splitUnquoted, stripListPrefix } from './packMarkdown';
import type { PackTransferGameId } from './packTypes';

export { exportFileName, formatPackExport, type PackExportFormat } from './packExport';

export type DetectedFormat = 'json' | 'csv' | 'tsv' | 'markdown' | 'text' | 'unknown';
export interface ImportDraft {
  name: string; blurb: string; private?: boolean; emoji?: string; pack: TransferPack;
  dropped: number; warnings: string[]; itemCount: number;
}
export interface ImportParseResult {
  format: DetectedFormat; drafts: ImportDraft[]; errors: string[]; warnings: string[]; needsAiSuggestion: boolean;
}
type Game = PackTransferGameId;
type Raw = Record<string, unknown>;
const fields = (game: Game) => game === 'salad' ? ['secrets'] : listFields(game);
const record = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x);

export function countTransferItems(game: Game, pack: TransferPack): number {
  if (game === 'quiz' && 'categories' in pack)
    return pack.categories.reduce((n, c) => n + c.clues.filter(k => k.clue.trim() || k.answer.trim()).length, 0);
  const raw: Raw = { ...pack };
  return fields(game).reduce((n, f) => n + (Array.isArray(raw[f]) ? raw[f].length : 0), 0);
}

function draftOf(game: Game, raw: unknown, skipped = 0, notes: string[] = []) {
  const result = sanitizeTransferPack(game, raw);
  if (!result.ok) return { ok: false as const, error: result.error };
  const { pack, dropped, warnings } = result;
  const itemCount = countTransferItems(game, pack);
  if (!itemCount) return { ok: false as const, error: 'Pack has no usable items.' };
  const draft: ImportDraft = { name: pack.name, blurb: pack.blurb, private: pack.private,
    emoji: 'emoji' in pack ? pack.emoji : undefined, pack, itemCount, dropped: skipped + dropped,
    warnings: [...new Set([...notes, ...warnings])] };
  return { ok: true as const, draft };
}

export function validateImportDraft(game: Game, draft: ImportDraft): { ok: true; draft: ImportDraft } | { ok: false; error: string } {
  if (!draft.name.trim()) return { ok: false, error: 'Enter a pack name.' };
  const { name, blurb, emoji } = draft;
  return draftOf(game, { ...draft.pack, name, blurb, emoji, private: draft.private }, draft.dropped, draft.warnings);
}

const split = (line: string, sep: string) => splitUnquoted(line, sep).map(decodeMdValue);
function list(value = ''): unknown {
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    try { return JSON.parse(trimmed); } catch { /* fall through to comma-separated items */ }
  }
  return split(value, ',').filter(Boolean);
}
function findClosingQuote(s: string, start: number): number {
  for (let i = start + 1; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '"') return i;
  }
  return -1;
}
function parseGibberishTail(rawTail: string): [string, string] {
  const tail = rawTail.trim();
  if (tail.endsWith(')')) {
    const parens: number[] = [];
    let openAt = -1;
    let lastNonSpace = '';
    for (let i = 0; i < tail.length; i++) {
      const ch = tail[i];
      if (ch === '"' && (i === 0 || lastNonSpace === '(')) {
        const end = findClosingQuote(tail, i);
        if (end !== -1) {
          i = end;
          lastNonSpace = '"';
          continue;
        }
      }
      if (ch === '(') parens.push(i);
      else if (ch === ')') {
        const matched = parens.pop() ?? -1;
        if (i === tail.length - 1) openAt = parens.length === 0 ? matched : -1;
      }
      if (!/\s/.test(ch)) lastNonSpace = ch;
    }
    if (openAt > 0) {
      return [decodeMdValue(tail.slice(0, openAt)), decodeMdValue(tail.slice(openAt + 1, -1))];
    }
  }
  return [decodeMdValue(tail), ''];
}
const key = (s: string) => s.trim().toLowerCase().replace(/[ _-]/g, '');
const widths: Partial<Record<Game, number[]>> = { dial: [2], gibberish: [2, 3], taboo: [6], quiz: [3], trivia: [6] };

// Both spreadsheets and hand-written sections feed the same game row reader.
class Candidate {
  raw: Raw;
  skipped = 0;
  groups = new Map<string, { name: string; clues: Raw[] }>();
  constructor(readonly game: Game, meta: Raw = {}) {
    this.raw = { ...meta, [fields(game)[0]]: [] };
  }
  add(field: string, item: unknown) {
    ((this.raw[field] ??= []) as unknown[]).push(item);
  }
  row(c: string[], section = '', category = '', categoryKey = '') {
    const [a, b, d] = c;
    switch (this.game) {
      case 'dial': if (c.length === 2) return this.add('cards', { left: a, right: b }); break;
      case 'gibberish': if ([2, 3].includes(c.length)) return this.add('cards', { phrase: a, answer: b, hint: d }); break;
      case 'taboo': if ([2, 6].includes(c.length)) return this.add('cards', { word: a, banned: c.length === 2 ? list(b) : c.slice(1) }); break;
      case 'trivia': if (c.length === 6) return this.add('questions', c.join(' | ')); break;
      case 'quiz': {
        let groupKey = categoryKey || category;
        let levelIdx = -1;
        if (c.length === 5) {
          const [catIdx, catName, lvl, clue, answer] = c;
          category = catName;
          groupKey = `${catIdx}:${catName}`;
          levelIdx = Number(lvl) - 1;
          if (!Number.isInteger(levelIdx) || levelIdx < 0 || levelIdx >= MAX_LEVELS) break;
          c = [clue, answer];
        } else if (c.length === 3) {
          const headingPrefix = categoryKey.includes(':') ? categoryKey.slice(0, categoryKey.indexOf(':') + 1) : '';
          category = a;
          groupKey = headingPrefix ? `${headingPrefix}${a}` : a;
          c = c.slice(1);
        }
        const blank = c.length === 2 && !c[0] && !c[1];
        if (c.length !== 2 || !category || (!blank && !c.every(Boolean))) break;
        let group = this.groups.get(groupKey);
        if (!group) {
          group = { name: category, clues: [] };
          this.groups.set(groupKey, group);
          this.add('categories', group);
        }
        const tile = { clue: c[0], answer: c[1] };
        if (levelIdx >= 0) {
          const existing = group.clues[levelIdx] as { clue?: string; answer?: string } | undefined;
          if (existing && (existing.clue || existing.answer)) break;
          while (group.clues.length < levelIdx) group.clues.push({ clue: '', answer: '' });
          group.clues[levelIdx] = tile;
        } else {
          group.clues.push(tile);
        }
        return;
      }
      case 'snark':
        if (section === 'finals' && c.length === 4) return this.add('finals', { prompt: a, house: c.slice(1) });
        if (section !== 'finals' && c.length <= 2) {
          if (b) ((this.raw.safety ??= Object.create(null)) as Record<string, string>)[a] = b;
          return this.add('prompts', a);
        }
        break;
      case 'salad': break;
      default:
        if (c.length === 1) {
          const field = this.game === 'hand' ? section || (/___|\?$/.test(a) ? 'prompts' : 'answers')
            : this.game === 'sketch' ? section || 'words' : fields(this.game)[0];
          return this.add(field, a);
        }
    }
    this.skipped++;
  }
}

function checkHeader(game: Game, id: unknown, version: unknown) {
  const error = packHeaderProblem(game, id, version);
  if (error) throw Error(error);
}

function structured(game: Game, meta: Record<string, string>, body: string) {
  if (meta.game) checkHeader(game, meta.game, FORMAT);
  const pack = new Candidate(game, { ...meta, private: meta.private?.toLowerCase() === 'true' });
  let section = '', category = '', categoryKey = '', catSeq = 0, question = '', hasQuestion = false;
  let secret: Raw | undefined;
  const lines = body.split('\n').map(s => s.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1,6}\s/.test(line)) {
      const title = line.replace(/^#+\s+/, '');
      if (hasQuestion) { pack.skipped++; question = ''; hasQuestion = false; }
      if (game === 'quiz') {
        category = decodeMdValue(title.replace(/^category:\s*/i, ''));
        categoryKey = `${++catSeq}:${category}`;
      }
      else if (game === 'salad' && /^secret:/i.test(title)) {
        secret = { answer: decodeMdValue(title.replace(/^secret:\s*/i, '')), words: Object.create(null), also: [] };
        pack.add('secrets', secret);
      } else if ([...fields(game), ...(game === 'snark' ? ['finals'] : [])].includes(title.toLowerCase())) section = title.toLowerCase();
      else pack.skipped++;
      continue;
    }
    if (line.includes('|') && /^\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      let end = i + 2;
      while (end < lines.length && lines[end].includes('|') && !lines[end].startsWith('#')) end++;
      const table = parseMarkdownTable(lines.slice(i, end));
      if (table) { for (const row of table.rows) pack.row(row, section, category, categoryKey); }
      else pack.skipped += end - i;
      i = end - 1;
      continue;
    }
    const item = stripListPrefix(line);
    if (game === 'salad' && secret) {
      const m = /^([\w]+):\s*(.*)$/.exec(item);
      if (!m) { pack.skipped++; continue; }
      const k = key(m[1]);
      if (k === 'category' || k === 'level') secret[k] = decodeMdValue(m[2]);
      else if (k === 'also') secret.also = list(m[2]);
      else (secret.words as Raw)[k] = list(m[2]);
    } else if (game === 'quiz' && /^Q:/i.test(item)) {
      if (hasQuestion) pack.skipped++;
      question = decodeMdValue(item.slice(2));
      hasQuestion = true;
    } else if (game === 'quiz' && /^A:/i.test(item)) {
      pack.row([question, decodeMdValue(item.slice(2))], section, category, categoryKey);
      question = '';
      hasQuestion = false;
    } else {
      let cells = widths[game] || game === 'snark' ? split(item, '|') : [decodeMdValue(item)];
      if (cells.length === 1) {
        if (game === 'dial') cells = split(item, ' - ');
        if (game === 'taboo') cells = split(item, ':');
        if (game === 'gibberish') {
          const rawPair = splitUnquoted(item, '=');
          if (rawPair.length === 2) {
            const [ans, hint] = parseGibberishTail(rawPair[1]);
            cells = [decodeMdValue(rawPair[0]), ans, hint];
          }
        }
      }
      pack.row(cells, section, category, categoryKey);
    }
  }
  if (hasQuestion) pack.skipped++;
  return pack;
}

function spreadsheet(game: Game, rows: string[][], forced: boolean): Candidate[] | null {
  if (!rows.length) return [];
  const headers = rows[0].map(key);
  const payload = CSV_PAYLOAD_HEADERS[game].map(key);
  const party = headers.includes('partyboxversion');
  const named = headers.every(h => payload.includes(h)) && headers.some(h => payload.includes(h));
  if (!party && !named) {
    if (!widths[game]?.includes(headers.length) || !rows.every(r => r.length === headers.length)) {
      if (!forced || headers.length !== 1 || !rows.every(r => r.length === 1)) return null;
    }
    const pack = new Candidate(game);
    for (const row of rows) pack.row(row);
    return [pack];
  }
  if (party && !CSV_META_HEADERS.every(h => headers.includes(key(h)))) throw Error('Incomplete Party Box CSV header.');
  if (new Set(headers).size !== headers.length) throw Error('Duplicate spreadsheet header.');
  const groups = new Map<string, Candidate>(), signatures = new Map<string, string>();
  for (const row of rows.slice(1)) {
    const cells = Object.fromEntries(headers.map((h, i) => [h, row[i] ?? '']));
    if (party) checkHeader(game, cells.game, Number(cells.partyboxversion));
    if (party) for (const h of headers) cells[h] = unescapeSpreadsheetCell(cells[h]);
    const id = party ? cells.packid : '';
    const signature = JSON.stringify(CSV_META_HEADERS.map(key).filter(h => !['kind','type','rowtype','itemtype'].includes(h)).map(h => cells[h]));
    if (groups.has(id) && signatures.get(id) !== signature) throw Error('Conflicting metadata for pack ' + id);
    let pack = groups.get(id);
    if (!pack) {
      if (groups.size >= MAX_PACKS) throw Error('Too many packs.');
      pack = new Candidate(game, party ? { id, name: cells.packname ?? cells.name, blurb: cells.packblurb ?? cells.blurb,
        private: (cells.packprivate ?? cells.private) === 'true', emoji: cells.packemoji ?? cells.emoji } : {});
      groups.set(id, pack);
      signatures.set(id, signature);
    }
    if (row.length !== headers.length) { pack.skipped++; continue; }
    const kind = key(cells.kind || cells.type || cells.rowtype || cells.itemtype || '');
    const values = payload.filter(h => headers.includes(h) && !['kind','type','rowtype','itemtype'].includes(h)).map(h => cells[h]);
    if (game === 'sketch' || game === 'hand') {
      let added = false;
      for (const field of fields(game)) {
        const singular = field.slice(0, -1);
        const value = cells[field] || cells[singular] || ([field, singular].includes(kind) && (cells.text || cells.value || cells.item));
        if (value) { pack.add(field, value); added = true; }
      }
      if (!added) pack.skipped++;
    } else if (game === 'snark') {
      const final = kind.startsWith('final') || !!cells.finalprompt || !!cells.house1;
      pack.row(final ? [cells.finalprompt || cells.prompt, cells.house1, cells.house2, cells.house3]
        : [cells.prompt, cells.safety || cells.stockanswer], final ? 'finals' : 'prompts');
    } else if (game === 'salad') {
      const wordsRaw = cells.words || cells.wordsjson;
      let parsedWords: unknown;
      if (wordsRaw) {
        try { parsedWords = JSON.parse(wordsRaw); }
        catch { pack.skipped++; continue; }
      } else {
        parsedWords = Object.fromEntries(['noun','adjective','verb','place','time'].filter(k => cells[k]).map(k => [k, list(cells[k])]));
      }
      pack.add('secrets', { answer: cells.answer, category: cells.category, level: cells.level, also: list(cells.also || cells.alsojson), words: parsedWords });
    } else pack.row(values);
  }
  return [...groups.values()];
}

export function parsePackImport(game: Game, rawText: string, opts: { filename?: string; maxBytes?: number } = {}): ImportParseResult {
  const out: ImportParseResult = { format: 'unknown', drafts: [], errors: [], warnings: [], needsAiSuggestion: true };
  try {
    const limit = opts.maxBytes ?? MAX_FILE_BYTES;
    if (rawText.length > limit || new TextEncoder().encode(rawText).length > limit)
      throw Error(tooBigMessage(rawText.slice(0, HEAD_BYTES), game, 'File is too large.'));
    const text = rawText.trim(), filename = opts.filename?.toLowerCase() ?? '';
    let candidates: unknown[];
    if (/^[{[]/.test(text) || /\.(json|partybox\.txt)$/.test(filename)) {
      out.format = 'json';
      let data: unknown;
      try { data = JSON.parse(text); } catch { throw Error(NOT_A_PACK_FILE); }
      if (record(data) && ('jerkBox' in data || 'packs' in data)) {
        checkHeader(game, data.game, data.jerkBox);
        if (!Array.isArray(data.packs)) throw Error(NOT_A_PACK_FILE);
        if (!data.packs.length) throw Error('This file has no packs in it.');
        candidates = data.packs;
      } else candidates = [Array.isArray(data) ? { [fields(game)[0]]: data } : data];
    } else {
      // An exported spreadsheet can contain Markdown separators in any cell.
      const party = /^partybox_version([,\t])/i.exec(text);
      const forced = !!party || /\.(csv|tsv)$/.test(filename);
      const isMdFile = /\.(md|markdown)$/.test(filename);
      const looksLikeStructuredText = !forced && (isMdFile || /^(?:#|\||[-*•]\s|\d+[.)]\s)/.test(text));
      const first = text.split(/[\r\n]/, 1)[0];
      const looksLikeCsvHeader = /^(?:partybox_version,|[^,\t]+,[^,\t]+)/i.test(first) && !/[|=:]/.test(first);
      const delim = party ? (party[1] === ',' ? ',' : '\t') : forced ? (filename.endsWith('.tsv') ? '\t' : ',')
        : looksLikeStructuredText ? null
        : sniffDelimiter(rawText) ?? (first.includes('\t') ? '\t' : looksLikeCsvHeader ? ',' : null);
      let packs: Candidate[] | null = null;
      if (delim && (forced || !text.split(/\r?\n/).some((l) => /\s\|\s|\s=\s/.test(l)))) {
        out.format = delim === '\t' ? 'tsv' : 'csv';
        const parsed = parseDelimited(rawText, delim);
        if (parsed.error && forced) throw Error(parsed.error);
        if (!parsed.error) packs = spreadsheet(game, parsed.rows.filter(r => r.some(v => v.trim())), forced);
      }
      if (!packs) {
        out.format = /\.(md|markdown)$/.test(filename) || /^(?:#|\||[-*•]\s|\d+[.)]\s)/m.test(text) ? 'markdown' : 'text';
        const sections = splitPackSections(text);
        if (sections.length > MAX_PACKS) throw Error('Too many packs.');
        packs = sections.map(s => structured(game, s.meta, s.body));
      }
      candidates = packs;
    }
    if (candidates.length > MAX_PACKS) throw Error('Too many packs.');
    for (const candidate of candidates) {
      const skipped = candidate instanceof Candidate ? candidate.skipped : 0;
      const notes = skipped ? [skipped + ' unrecognized rows skipped.'] : [];
      const result = draftOf(game, candidate instanceof Candidate ? candidate.raw : candidate, skipped, notes);
      if (result.ok) { out.drafts.push(result.draft); out.warnings.push(...result.draft.warnings); }
      else out.errors.push(result.error);
    }
  } catch (e) { out.errors.push(e instanceof Error ? e.message : 'Invalid pack file.'); }
  out.needsAiSuggestion = !out.drafts.length || !!out.errors.length || !!out.warnings.length;
  return out;
}
