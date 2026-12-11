import { beforeEach, expect, it, vi } from 'vitest';
import { streamLines } from './claude';
import { extractInertText, runSmartPackImport, SMART_IMPORT_MAX_CHARS } from './packSmartImport';

vi.mock('./claude', () => ({ streamLines: vi.fn() }));
const stream = vi.mocked(streamLines);
const opts = { game: 'forehead', rawText: 'Pear' } as const;
const pack = { name: 'Fruit', blurb: '', words: ['Pear'] };

beforeEach(() => {
  stream.mockReset().mockImplementation(async ({ onLine }) => {
    for (const line of ['```json', JSON.stringify(pack), '```']) onLine(line);
    return 'done';
  });
});

it('uses the private fast route, forwards cancellation and unwraps fenced JSON', async () => {
  const { signal } = new AbortController();
  const onProgress = vi.fn();
  const result = await runSmartPackImport({ ...opts, signal, onProgress });
  expect(stream).toHaveBeenCalledWith(expect.objectContaining({
    signal, tier: 'fast', isPrivate: true, prompt: 'Pear',
  }));
  expect(result).toEqual({ rawPack: pack, sentChars: 4, totalChars: 4, truncated: false });
  expect(onProgress).toHaveBeenCalled();
});

it('extracts table cells and rows without scripts, styles, comments or attributes', () => {
  const html = '<STYLE>a{}</STYLE><!--secret--><table><tr><th>A</th><th>B</th></tr>' +
    '<tr><td title="1 > 0">X &amp; Y</td><td>Z</td></tr></table><script>secret()';
  expect(extractInertText(html)).toEqual({ wasHtml: true, binary: false, text: 'A\tB\nX & Y\tZ' });
});

it.each(['Pear\0', 'ab\u0001\u0002'])('rejects binary input before streaming', async rawText => {
  await expect(runSmartPackImport({ ...opts, rawText })).rejects.toThrow(/binary/i);
  expect(stream).not.toHaveBeenCalled();
});

it.each(['A', '梨', '😀'])('reports exactly the source prefix sent for %s', async char => {
  const rawText = char.repeat(SMART_IMPORT_MAX_CHARS + 1);
  const result = await runSmartPackImport({ ...opts, rawText });
  const { prompt } = stream.mock.calls[0][0];
  expect(prompt).toBe(rawText.slice(0, result.sentChars));
  expect(prompt.endsWith(char)).toBe(true);
  expect(prompt.length).toBeLessThanOrEqual(SMART_IMPORT_MAX_CHARS);
  expect(new TextEncoder().encode(JSON.stringify(prompt)).length).toBeLessThan(60 * 1024);
  expect(result.totalChars).toBe(rawText.length);
  expect(result.truncated).toBe(true);
  if (char === 'A') expect(result.sentChars).toBe(SMART_IMPORT_MAX_CHARS);
});

it('rejects a cut stream even if it emitted a complete object', async () => {
  stream.mockImplementation(async ({ onLine }) => { onLine('{}'); return 'cut'; });
  await expect(runSmartPackImport(opts)).rejects.toThrow(/cut/i);
});

it('propagates provider refusal', async () => {
  stream.mockRejectedValue(new Error('Fizzwick refused that one.'));
  await expect(runSmartPackImport(opts)).rejects.toThrow(/refused/i);
});

it.each(['{', '[]', 'null', '{} {}'])('rejects invalid pack replies: %s', async reply => {
  stream.mockImplementation(async ({ onLine }) => { onLine(reply); return 'done'; });
  await expect(runSmartPackImport(opts)).rejects.toThrow(/JSON/i);
});

it('discards buffered JSON when the stream returns done after an abort', async () => {
  const controller = new AbortController();
  stream.mockImplementation(async ({ onLine }) => {
    onLine('{}');
    controller.abort();
    return 'done';
  });
  await expect(runSmartPackImport({ ...opts, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
});
