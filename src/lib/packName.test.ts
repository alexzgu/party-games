import { describe, expect, it } from 'vitest';
import { PackName } from './packName.svelte';

describe('PackName.suggested', () => {
  it('is true only for Fizzwick’s own pick on screen', () => {
    const n = new PackName();
    n.begin('wizard', 'pastries', 'My pack');
    expect(n.suggested).toBe(false);
    n.suggest('Pastry Party');
    expect(n.value).toBe('Pastry Party');
    expect(n.suggested).toBe(true);
    n.type('Pastry Party!');
    expect(n.suggested).toBe(false);
  });

  it('is false for a seeded name, and after a reset', () => {
    const n = new PackName();
    n.begin('wizard', 'pastries', 'My pack');
    n.seed('From Source');
    n.suggest('Pastry Party');
    expect(n.value).toBe('From Source');
    expect(n.suggested).toBe(false);
    const m = new PackName();
    m.begin('wizard', 'pastries', 'My pack');
    m.suggest('Pastry Party');
    m.reset();
    expect(m.suggested).toBe(false);
  });

  it('goes with askAgain and comes back on restore', () => {
    const n = new PackName();
    n.begin('wizard', 'pastries', 'My pack');
    n.suggest('Pastry Party');
    const snap = n.snapshot();
    n.askAgain();
    expect(n.suggested).toBe(false);
    n.restore(snap);
    expect(n.suggested).toBe(true);
  });
});

describe('PackName.early (a name typed on the request screen)', () => {
  it('is taken as typed by the next wizard run: Fizzwick is not asked and cannot replace it', () => {
    const n = new PackName();
    n.early('  Our Trip  ');
    expect(n.ahead).toBe('  Our Trip  ');
    n.begin('wizard', 'beach trip', 'My pack');
    expect(n.value).toBe('Our Trip');
    expect(n.wanted).toBe(false);
    expect(n.suggested).toBe(false);
    n.suggest('Beach Bash');
    expect(n.value).toBe('Our Trip');
    expect(n.saved()).toBe('Our Trip');
  });

  it('blank leaves the name to Fizzwick as before', () => {
    const n = new PackName();
    n.early('   ');
    n.begin('wizard', 'beach trip', 'My pack');
    expect(n.wanted).toBe(true);
    expect(n.value).toBe('Beach Trip');
    n.suggest('Beach Bash');
    expect(n.value).toBe('Beach Bash');
    expect(n.suggested).toBe(true);
  });

  it('is cut to the longest name', () => {
    const n = new PackName();
    n.early('x'.repeat(60));
    n.begin('wizard', 'beach', 'My pack');
    expect(n.value).toHaveLength(40);
  });

  it('More (the same pack, nothing typed early since) keeps a name renamed on the review', () => {
    const n = new PackName();
    n.early('Our Trip');
    n.begin('wizard', 'beach trip', 'My pack');
    n.type('Renamed');
    n.begin('wizard', 'beach trip', 'My pack');
    expect(n.value).toBe('Renamed');
  });

  it('is never taken by a pasted list', () => {
    const n = new PackName();
    n.early('Our Trip');
    n.begin('paste', '', '');
    expect(n.value).toBe('');
    expect(n.wanted).toBe(true);
  });

  it('beats a remade pack’s source name', () => {
    const n = new PackName();
    n.early('Mine');
    n.begin('wizard', 'a version of it', 'My pack');
    n.seed('Their Pack');
    expect(n.value).toBe('Mine');
  });

  it('back to the request shows the typed name in the early field, and only that', () => {
    const n = new PackName();
    n.early('Our Trip');
    n.begin('wizard', 'beach trip', 'My pack');
    n.type('Renamed');
    n.reset();
    expect(n.ahead).toBe('Renamed');
    expect(n.value).toBe('Renamed');

    const m = new PackName();
    m.begin('wizard', 'beach trip', 'My pack');
    m.suggest('Beach Bash');
    m.reset();
    expect(m.ahead).toBe('');
    expect(m.value).toBe('');
  });

  it('changed after going back is taken for the same request', () => {
    const n = new PackName();
    n.early('Our Trip');
    n.begin('wizard', 'beach trip', 'My pack');
    n.reset();
    n.early('Better Name');
    n.begin('wizard', 'beach trip', 'My pack');
    expect(n.value).toBe('Better Name');
    expect(n.wanted).toBe(false);
  });

  it('emptied after going back lets the typed name go for the same request', () => {
    const n = new PackName();
    n.early('Our Trip');
    n.begin('wizard', 'beach trip', 'My pack');
    n.reset();
    n.early('');
    n.begin('wizard', 'beach trip', 'My pack');
    expect(n.wanted).toBe(true);
    expect(n.value).toBe('Beach Trip');
    n.suggest('Beach Bash');
    expect(n.value).toBe('Beach Bash');
  });

  it('left alone after going back, a new request still takes the name it shows', () => {
    const n = new PackName();
    n.early('Our Trip');
    n.begin('wizard', 'beach trip', 'My pack');
    n.reset();
    n.begin('wizard', 'mountain trip', 'My pack');
    expect(n.value).toBe('Our Trip');
    expect(n.wanted).toBe(false);
  });

  it('counts as typing: a snapshot from before it is not put back', () => {
    const n = new PackName();
    n.begin('wizard', 'beach trip', 'My pack');
    n.suggest('Beach Bash');
    const snap = n.snapshot();
    n.reset();
    n.early('Mine');
    n.begin('wizard', 'beach trip', 'My pack');
    n.restore(snap);
    expect(n.value).toBe('Mine');
  });

  it('a snapshot after it restores the typed name', () => {
    const n = new PackName();
    n.early('Mine');
    n.begin('wizard', 'beach trip', 'My pack');
    const snap = n.snapshot();
    n.hold(true);
    n.hold(false);
    n.restore(snap);
    expect(n.value).toBe('Mine');
    expect(n.wanted).toBe(false);
  });
});
