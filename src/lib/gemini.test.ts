// Google's stream and error shapes, as its docs and a live wrong-key reply show them.
import { describe, expect, it } from 'vitest';
import { GEMINI_THINKING_ROOM, geminiBody, geminiEvent, geminiRefusal } from './gemini';

describe('Gemini requests', () => {
  it('keeps nothing at Google, names both sides of a conversation and leaves room to think', () => {
    const messages = [{ role: 'user', content: 'u1' }, { role: 'assistant', content: 'a1' }, { role: 'user', content: 'u2' }] as const;
    const text = (t: string) => [{ type: 'text', text: t }];
    expect(geminiBody({ model: 'gemini-helium', system: 'sys', messages, maxTokens: 128 })).toEqual({
      model: 'gemini-helium', stream: true, store: false, system_instruction: 'sys',
      input: [{ type: 'user_input', content: text('u1') }, { type: 'model_output', content: text('a1') }, { type: 'user_input', content: text('u2') }],
      generation_config: { max_output_tokens: 128 + GEMINI_THINKING_ROOM, thinking_level: 'minimal' },
    });
    // The Thorough model has no "minimal" and would refuse it.
    expect(geminiBody({ model: 'gemini-4-neon', messages, maxTokens: 1 })).toMatchObject({ generation_config: { thinking_level: 'low' } });
  });
});

describe('Gemini replies', () => {
  it('reads words from the opening event and the deltas, never its thoughts', () => {
    const read = (e: object) => geminiEvent(e).text ?? '';
    expect(read({ event_type: 'step.start', step: { type: 'model_output', content: [{ type: 'text', text: 'First' }] } })).toBe('First');
    expect(read({ event_type: 'step.start', step: { type: 'model_output' } })).toBe('');
    expect(read({ event_type: 'step.start', step: { type: 'thought', summary: [{ type: 'text', text: 'Hmm' }] } })).toBe('');
    expect(read({ event_type: 'step.delta', delta: { type: 'text', text: ' words' } })).toBe(' words');
    expect(read({ event_type: 'step.delta', delta: { type: 'thought_summary', content: { type: 'text', text: 'Hmm' } } })).toBe('');
  });

  it('tells finished, cut off, refused and broken apart', () => {
    const end = (status: string, more = {}) => geminiEvent({ event_type: 'interaction.completed', interaction: { status, ...more } });
    expect(end('completed')).toEqual({ stop: 'done' });
    expect(end('incomplete')).toEqual({ stop: 'cut' });
    expect(end('failed')).toHaveProperty('error');
    expect(end('failed', { errors: [{ code: 'safety' }] })).toEqual({ stop: 'refusal' });
    expect(geminiEvent({ event_type: 'error', error: { code: 'prohibited_content', message: 'no' } })).toEqual({ stop: 'refusal' });
    expect(geminiEvent({ event_type: 'error', error: { code: 'gateway_timeout', message: 'late' } })).toEqual({ error: 'late' });
  });

  it('knows a wrong key by its reason: a 400 in a list, not the documented 401', () => {
    const live = JSON.stringify([{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }]);
    expect(geminiRefusal(400, live)).toEqual({ why: 'key', message: 'API key not valid. Please pass a valid API key.' });
    const plain = (status: number, code: string) => geminiRefusal(status, JSON.stringify({ error: { code, message: 'm' } })).why;
    expect(plain(400, 'invalid_request')).toBe(null);
    expect(plain(400, 'failed_precondition')).toBe('billing');
    expect(plain(402, 'payment_required')).toBe('billing');
    expect(plain(429, 'quota_exceeded')).toBe('quota');
    expect(plain(429, 'rate_limit_exceeded')).toBe(null);
    expect(geminiRefusal(503, '<html>')).toEqual({ why: null, message: 'HTTP 503' });
  });
});
