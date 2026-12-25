import { describe, expect, it } from 'vitest';
import { ANIMAL_FACE, AUTO_FACES, FACE_CHOICES, autoFace, isFace } from './faces';
import { faceOf, myFace, setFace, setOwnFace, showRoomFaces } from './faces.svelte';
import { ANIMALS } from './username';

describe('player emojis', () => {
  it('gives every name one, the same every time: its own emoji, its animal, or one from its letters', () => {
    expect(autoFace('Sneaky Otter')).toBe('🦦');
    expect(autoFace('sneaky  OTTER ')).toBe('🦦');
    expect(autoFace('Foxy')).not.toBe(''); // no animal by itself, still a face
    expect(autoFace('Alex 🌵')).toBe('🌵');
    expect(autoFace('🤖 Bolt')).toBe('🤖');
    expect(autoFace('Alex')).toBe(autoFace(' ALEX '));
    const eight = Array.from({ length: 9 }, (_, i) => autoFace(`Player ${i + 1}`));
    expect(new Set(eight).size).toBe(9);
  });

  it('offers only emojis a player may have, each once', () => {
    for (const f of [...FACE_CHOICES, ...AUTO_FACES, ...ANIMALS.map((a) => ANIMAL_FACE[a])]) expect(isFace(f), f).toBe(true);
    expect(new Set(FACE_CHOICES).size).toBe(FACE_CHOICES.length);
  });

  it('takes one emoji and nothing else, never a bot or spectator mark', () => {
    for (const ok of ['🇺🇸', '👩‍🚀', '👍🏽', '1️⃣']) expect(isFace(ok), ok).toBe(true);
    for (const no of ['', 'A', '7', '🦊🦊', '🦊 ', '<b>', '🤖', '👀', '©', null, 5, '👩' + '‍👩'.repeat(20)]) expect(isFace(no), String(no)).toBe(false);
  });

  it('remembers a pick by name out of a room, and shows what the room says in one', () => {
    setFace('Dana', '🍕');
    expect(faceOf('dana')).toBe('🍕');
    showRoomFaces([['Alex', '🔥'], ['Bo', 'not an emoji'], 'junk', [1, '🔥']]);
    expect(faceOf('ALEX')).toBe('🔥');
    expect(faceOf('Bo')).toBe(autoFace('Bo'));
    expect(faceOf('Dana')).toBe(autoFace('Dana')); // what the others in the room see too
    showRoomFaces('nonsense');
    expect(faceOf('Alex')).toBe(autoFace('Alex'));
    showRoomFaces(null);
    expect(faceOf('Dana')).toBe('🍕');
    setFace('Dana', '');
    expect(faceOf('Dana')).toBe(autoFace('Dana'));
    setOwnFace('nope');
    expect(myFace('Otter')).toBe('🦦');
    setOwnFace('👻');
    expect(myFace('Otter')).toBe('👻');
    setOwnFace('');
  });
});
