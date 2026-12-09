// A private pack's cards never go to Fizzwick in a request about another pack, yet repeats of
// them are still dropped on the phone. A fake stream and a fake localStorage only.
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Sent { prompt: string; messages?: readonly { role: string; content: string }[]; isPrivate: boolean; onLine: (l: string) => void }
const sent: Sent[] = [];
let reply: string[] = [];
vi.mock('./claude', async (real) => ({
  ...(await real<typeof import('./claude')>()),
  streamLines: async (o: Sent) => {
    sent.push(o);
    reply.forEach((l) => o.onLine(l));
    return 'done';
  },
}));

const { customQuick, quickPacks } = await import('./content');
const { exactly } = await import('./cap');
const { streamChange } = await import('./wizardChange');
const { fixCards } = await import('./fixCards');
const { CHANGE, FIX, generatePrompts, morePrompts } = await import('../games/quick/generate');

const SECRET = "things in Dana's attic";
const all = (r: Sent) => JSON.stringify(r.messages ?? r.prompt);

beforeEach(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
  sent.length = 0;
  reply = [];
  customQuick.put({ id: 'my-attic', name: 'Attic', blurb: '', prompts: [SECRET] }, () => ({ private: true }));
  customQuick.put({ id: 'my-dorm', name: 'Dorm', blurb: '', prompts: ['things in a dorm room'] });
});

describe("a private pack's cards", () => {
  it("never go in another pack's first run, yet a repeat of one is still dropped", async () => {
    reply = [SECRET, 'things at a tailgate'];
    const got: string[] = [];
    // Every prompt on the phone, as the make page gathers them: the private pack's included.
    const existing = quickPacks().flatMap((p) => p.prompts);
    expect(existing).toContain(SECRET);
    await generatePrompts({ theme: 'a house party', amount: exactly(5), existing, isPrivate: false, onPrompt: (p) => got.push(p) });
    expect(all(sent[0])).not.toContain('Dana');
    expect(all(sent[0])).toContain('things in a dorm room');
    expect(sent[0].isPrivate).toBe(false);
    expect(got).toEqual(['things at a tailgate']);
  });

  it("never go in Add more, a change or a fix on another pack", async () => {
    const others = quickPacks().filter((p) => p.id !== 'my-dorm').flatMap((p) => p.prompts);
    const dorm = customQuick.all().find((p) => p.id === 'my-dorm')!;
    reply = [SECRET, 'things in a laundry room'];
    const got: string[] = [];
    await morePrompts(dorm, others, { count: 5, amount: exactly(5), steer: '', avoid: [], onItem: (p) => got.push(p) });
    expect(got).toEqual(['things in a laundry room']);
    await streamChange(CHANGE, { request: 'dorms', asked: 2, kept: ['things in a dorm room'], removed: [], earlier: [], ask: 'harder', avoid: others, named: false, isPrivate: false, onItem: () => {} });
    await fixCards(FIX, { request: 'dorms', name: dorm.name, blurb: '', picked: ['things in a dorm room'], problem: '', kept: [], others, isPrivate: false });
    expect(sent).toHaveLength(3);
    for (const r of sent) {
      expect(all(r)).not.toContain('Dana');
      expect(r.isPrivate).toBe(false);
    }
  });

  it('go in a request about that pack itself, marked private', async () => {
    const attic = customQuick.all().find((p) => p.id === 'my-attic')!;
    await morePrompts(attic, ['things in a dorm room'], { count: 5, amount: exactly(5), steer: '', avoid: [], onItem: () => {} });
    expect(all(sent[0])).toContain("Dana's attic");
    expect(sent[0].isPrivate).toBe(true);
  });
});
