// What each player in this screen's room joined on. Player ids are random and never repeat, so one
// map serves whichever room is open; only the host screen has one, so phones show nothing.
import type { DeviceKind } from '../device';

let devices = $state.raw<ReadonlyMap<string, DeviceKind>>(new Map());

/** HostLink's word on who is connected now, and on what. */
export function showDevices(now: ReadonlyMap<string, DeviceKind>): void { devices = now; }

/** The device a player is connected on; undefined for a bot, someone away or a page too old to say. */
export const deviceFor = (pid: string): DeviceKind | undefined => devices.get(pid);
