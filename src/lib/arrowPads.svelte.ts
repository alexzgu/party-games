// The arrow buttons of the arcade games (Snake, Jaywalkers). A computer has keys for that, so there
// they stay away until someone asks for them; everywhere else they are always on.
import { deviceKind, type DeviceKind } from './device';
import { load, save } from './storage';

const KEY = 'arcade:arrows';

/** Whether the arrows show before anyone has chosen: not on a computer, unless its screen takes fingers. */
export const arrowsFirst = (kind: DeviceKind, touch: boolean): boolean => kind !== 'computer' || touch;

const touch = typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches;
/** A computer: its players sit side by side at the keys, and may show or hide the arrows. */
export const atKeys = deviceKind === 'computer';

const kept = load<unknown>(KEY, null);
let shown = $state(atKeys && typeof kept === 'boolean' ? kept : arrowsFirst(deviceKind, touch));

export const arrows = {
  get shown() { return shown; },
  set shown(on: boolean) { shown = on; save(KEY, on); },
};
