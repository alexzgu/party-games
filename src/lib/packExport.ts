import { gameName } from '../app.config';
import { serializeCsv } from './packDelimited';
import { FORMAT, MAX_FILE_BYTES, MAX_PACKS, snapshotTransferPack, type TransferPack } from './packfile';
import { encodeMdValue } from './packMarkdown';
import { slugify, type PackTransferGameId } from './packTypes';
import type {
  BrawlPack, GibberishPack, HandPack, QuickPack, QuizBoard, SaladPack,
  SketchPack, SnarkPack, SpectrumPack, TabooPack, TriviaPack, WordDeck,
} from './packTypes';

export type PackExportFormat = 'json' | 'csv' | 'text';

export const CSV_META_HEADERS = ['partybox_version', 'game', 'pack_id', 'pack_name', 'blurb', 'private'] as const;
const slots = ['adjective', 'noun', 'verb', 'place', 'time'] as const;
export const CSV_PAYLOAD_HEADERS: Record<PackTransferGameId, readonly string[]> = {
  forehead: ['word'],
  dial: ['left', 'right'],
  gibberish: ['phrase', 'answer', 'hint'],
  quiz: ['category_index', 'category', 'level', 'clue', 'answer'],
  taboo: ['word', 'banned_1', 'banned_2', 'banned_3', 'banned_4', 'banned_5'],
  quick: ['prompt'],
  snark: ['kind', 'prompt', 'safety', 'house_1', 'house_2', 'house_3'],
  salad: ['answer', 'category', 'level', 'also', ...slots],
  brawl: ['title'],
  rather: ['prompt'],
  likely: ['prompt'],
  trivia: ['category', 'question', 'answer', 'wrong_1', 'wrong_2', 'wrong_3'],
  sketch: ['kind', 'text'],
  hand: ['kind', 'text'],
};

export function exportWarning(count: number, bytes: number): string {
  if (count <= MAX_PACKS && bytes <= MAX_FILE_BYTES) return '';
  const advice = count > 1 ? 'Export each pack separately from its editor.' : 'Split the pack into smaller packs before exporting.';
  return `Party Box cannot import this file. Imports allow up to ${MAX_PACKS} packs and 1 MB per file. ${advice}`;
}

const extensions = { json: '.json', csv: '.csv', text: '.md' };
export function exportFileName(game: PackTransferGameId, format: PackExportFormat, packId?: string, forShare = false): string {
  const ext = format === 'json' && forShare ? '.partybox.txt' : extensions[format];
  return `${slugify(gameName(game))}-${packId ? slugify(packId) : 'my-packs'}${ext}`;
}

const list = (values: string[]) => values.map(value => [value]);
const prompts = (pack: TransferPack) => list((pack as QuickPack).prompts);
const tagged = (kind: string, values: string[]) => values.map(value => [kind, value]);
const jsonList = (values?: string[]) => values?.length ? JSON.stringify(values) : '';

const payload: Record<PackTransferGameId, (pack: TransferPack) => string[][]> = {
  forehead: p => list((p as WordDeck).words),
  quick: prompts, rather: prompts, likely: prompts,
  brawl: p => list((p as BrawlPack).titles),
  dial: p => (p as SpectrumPack).cards.map(c => [c.left, c.right]),
  gibberish: p => (p as GibberishPack).cards.map(c => [c.phrase, c.answer, c.hint]),
  taboo: p => (p as TabooPack).cards.map(c => [c.word, ...c.banned]),
  quiz: p => (p as QuizBoard).categories.flatMap((c, i) =>
    c.clues.map((tile, j) => [String(i + 1), c.name, String(j + 1), tile.clue, tile.answer])),
  snark: p => {
    const { prompts, safety, finals } = p as SnarkPack;
    return [
      ...prompts.map(q => ['prompt', q, safety && Object.hasOwn(safety, q) ? safety[q] : '', '', '', '']),
      ...(finals ?? []).map(f => ['final', f.prompt, '', ...f.house]),
    ];
  },
  salad: p => (p as SaladPack).secrets.map(s => [
    s.answer, s.category, s.level, jsonList(s.also), ...slots.map(slot => jsonList(s.words[slot])),
  ]),
  trivia: p => (p as TriviaPack).questions.map(q => q.split('|').map(part => part.trim())),
  sketch: p => [...tagged('word', (p as SketchPack).words), ...tagged('idea', (p as SketchPack).ideas)],
  hand: p => [...tagged('prompt', (p as HandPack).prompts), ...tagged('answer', (p as HandPack).answers)],
};

const md = encodeMdValue;
const field = (label: string, value: string) => `${label}: ${md(value)}`;
const bullet = (value: string) => `- ${md(value)}`;
const joined = (row: string[], separator: string) => row.map(v => md(v, [separator.trim()])).join(separator);
function table(title: string, headers: string[], rows: string[][]): string[] {
  return [
    '', '## ' + title,
    '| ' + joined(headers, ' | ') + ' |',
    '| ' + headers.map(() => '---').join(' | ') + ' |',
    ...rows.map(row => '| ' + joined(row, ' | ') + ' |'),
  ];
}

function markdownBody(game: PackTransferGameId, pack: TransferPack): string[] {
  if (game === 'quiz') return (pack as QuizBoard).categories.flatMap(c => [
    '', field('## Category', c.name), ...c.clues.flatMap(t => [field('Q', t.clue), field('A', t.answer)]),
  ]);
  if (game === 'salad') return (pack as SaladPack).secrets.flatMap(s => {
    const choices = (label: string, values?: string[]) => values?.length ? [label + ': ' + joined(values, ', ')] : [];
    return ['', field('## Secret', s.answer), field('Category', s.category), field('Level', s.level),
      ...choices('Also', s.also), ...slots.flatMap(slot => choices(slot, s.words[slot]))];
  });

  const rows = payload[game](pack);
  switch (game) {
    case 'snark': return [
      ...table('Prompts', ['Prompt', 'Safety'], rows.filter(r => r[0] === 'prompt').map(r => r.slice(1, 3))),
      ...table('Finals', ['Prompt', 'House 1', 'House 2', 'House 3'],
        rows.filter(r => r[0] === 'final').map(r => [r[1], ...r.slice(3)])),
    ];
    case 'hand':
    case 'sketch': {
      const sections = game === 'hand' ? [['Prompts', 'prompt'], ['Answers', 'answer']] : [['Words', 'word'], ['Ideas', 'idea']];
      return sections.flatMap(([title, kind]) => ['', '## ' + title, ...rows.filter(r => r[0] === kind).map(r => bullet(r[1]))]);
    }
    case 'dial':
    case 'trivia': return rows.map(row => joined(row, ' | '));
    case 'gibberish': return rows.map(([phrase, answer, hint]) =>
      `${md(phrase, ['='])} = ${md(answer, ['=', '('])} (${md(hint, ['(', ')'])})`);
    case 'taboo': return rows.map(([word, ...banned]) => `${md(word, [':'])}: ${joined(banned, ', ')}`);
    default: return rows.map(([value]) => bullet(value));
  }
}

export function formatPackExport(game: PackTransferGameId, packs: readonly TransferPack[], format: PackExportFormat):
  { text: string; ext: string; mime: string } {
  const snapshots = packs.map(p => snapshotTransferPack(game, p));
  const ext = extensions[format];
  if (format === 'json') {
    const text = JSON.stringify({ jerkBox: FORMAT, game, packs: snapshots }, null, 2);
    return { text, ext, mime: 'application/json;charset=utf-8' };
  }

  // The snapshot keeps the game's pack shape while removing device-only metadata.
  const portable = snapshots as unknown as TransferPack[];
  if (format === 'csv') {
    const columns = CSV_PAYLOAD_HEADERS[game];
    const headers = [...CSV_META_HEADERS, ...(game === 'forehead' ? ['emoji'] : []), ...columns];
    const rows = portable.flatMap(p => {
      const meta = [String(FORMAT), game, p.id, p.name, p.blurb, p.private ? 'true' : ''];
      if (game === 'forehead') meta.push((p as WordDeck).emoji);
      const items = payload[game](p);
      if (!items.length) items.push(columns.map(() => ''));
      return items.map(row => [...meta, ...row]);
    });
    return { text: serializeCsv(headers, rows), ext, mime: 'text/csv;charset=utf-8' };
  }

  const text = portable.map(p => [
    field('# Pack', p.name), field('Game', game), field('ID', p.id), field('Blurb', p.blurb),
    ...(p.private ? ['Private: true'] : []), ...(game === 'forehead' ? [field('Emoji', (p as WordDeck).emoji)] : []),
    '', ...markdownBody(game, p),
  ].join('\n')).join('\n\n');
  return { text, ext, mime: 'text/markdown;charset=utf-8' };
}
