import { describe, expect, it } from 'vitest';
import { anthropicSources, cleanTitle, openaiResponsesEvent, safeSourceUrl } from './webSources';

const source = { url: 'https://www.example.org/fact', host: 'example.org', title: 'Fact' };
const citation = { url: source.url + '#section', title: ' Fact ' };

describe('web source sanitizing', () => {
  it('keeps a public HTTPS URL and its query, dropping the fragment', () => {
    expect(safeSourceUrl('https://example.org/a?q=b#section')).toBe('https://example.org/a?q=b');
  });

  it.each([
    'http://example.org', 'javascript:alert(1)', 'https://127.0.0.1', 'https://[::1]',
    'https://localhost', 'https://app.localhost', 'https://user@example.org',
    'https://:password@example.org', 'https://example.org/' + 'a'.repeat(2048),
  ])('rejects unsafe URL %.40s', (url) => {
    expect(safeSourceUrl(url)).toBeNull();
  });

  it('cleans title controls and spacing, limits code points and defaults to the host', () => {
    expect(cleanTitle(' A\u0000 B\u202eC\n D ', source.host)).toBe('A BC D');
    expect(cleanTitle('🎈'.repeat(121), source.host)).toBe('🎈'.repeat(119) + '…');
    expect(cleanTitle('\u200b\t', source.host)).toBe(source.host);
  });

  it('reads both Anthropic citation deltas and distinct safe search results', () => {
    expect(anthropicSources({ delta: { type: 'citations_delta',
      citation: { type: 'web_search_result_location', ...citation } } })).toEqual([source]);
    const hit = { type: 'web_search_result', ...citation };
    expect(anthropicSources({ content_block: { type: 'web_search_tool_result',
      content: [hit, { ...hit, url: source.url }, { ...hit, url: 'http://example.org' }] } })).toEqual([source]);
  });

  it('reads Responses annotations and counts only completed web search items', () => {
    const annotation = { type: 'url_citation', ...citation };
    const added = (a: object) => openaiResponsesEvent({ type: 'response.output_text.annotation.added', annotation: a });
    expect(added(annotation)).toEqual({ source });
    expect(added({ ...annotation, url: 'https://localhost' })).toEqual({});
    const item = { type: 'web_search_call' };
    expect(openaiResponsesEvent({ type: 'response.output_item.added', item })).toEqual({});
    expect(openaiResponsesEvent({ type: 'response.output_item.done', item })).toEqual({ search: true });
    expect(openaiResponsesEvent({ type: 'response.completed',
      response: { output: [{ content: [{ type: 'refusal' }] }] } })).toEqual({ stop: 'refusal' });
  });
});
