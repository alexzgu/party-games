import { expect, it } from 'vitest';
import { radioKeys } from './radioKeys';

it.each([
  ['ArrowLeft', 0, 2],
  ['ArrowUp', 2, 1],
  ['ArrowRight', 2, 0],
  ['ArrowDown', 0, 1],
  ['Home', 1, 0],
  ['End', 1, 2],
  ['Tab', 1, null],
  [' ', 1, null],
] as const)('%s moves focus and selection together or leaves the native action alone', (key, from, to) => {
  const actions: string[] = [];
  const buttons = [0, 1, 2].map(i => ({
    focus() { actions.push('focus ' + i); },
    click() { actions.push('click ' + i); },
  }));
  const currentTarget = Object.assign(buttons[from], { parentElement: { querySelectorAll: () => buttons } });
  radioKeys({ key, currentTarget, preventDefault() { actions.push('prevent'); } } as unknown as Parameters<typeof radioKeys>[0]);
  expect(actions).toEqual(to === null ? [] : ['prevent', 'focus ' + to, 'click ' + to]);
});
