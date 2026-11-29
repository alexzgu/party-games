// The add form's card is kept by the editor (CardForm.svelte `draft`), so the form can come and
// go without losing what was typed, and Share waits on it and on the paste box alike.
import { describe, expect, it } from 'vitest';
import { addHolds, draftOf } from './cards';

describe("Don't Say It's add box", () => {
  it('starts empty, or with a card to change', () => {
    expect(draftOf()).toEqual({ word: '', banned: ['', '', '', '', ''] });
    expect(draftOf({ word: 'Pizza', banned: ['Cheese', 'Slice'] })).toEqual({ word: 'Pizza', banned: ['Cheese', 'Slice', '', '', ''] });
  });

  it('holds something while a card is typed or the paste box has text, whichever is shown', () => {
    expect(addHolds(draftOf(), '')).toBe(false);
    expect(addHolds({ word: ' ', banned: ['', ' ', '', '', ''] }, '  \n')).toBe(false);
    expect(addHolds({ ...draftOf(), word: 'Pizza' }, '')).toBe(true);
    expect(addHolds({ ...draftOf(), banned: ['', '', 'Slice', '', ''] }, '')).toBe(true);
    expect(addHolds(draftOf(), 'Pizza: Cheese')).toBe(true);
  });
});
