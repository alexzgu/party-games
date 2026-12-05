// Foldable and multi-screen orientation behavior for Heads Down. (sensors.svelte.ts):
// inner ("big") and cover ("baby") displays keep independent orientation frames, switch
// immediately on fold/unfold, learn quickly on Start before the lift, and resist mid-sample
// landscape locks and false sign inversions.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gravity } from '../../lib/motion';

type Listener = (e: unknown) => void;

const G = 9.8;
const READING: Gravity = [0, 8, 5.6]; // spec portrait reading pose (top = +y, screen facing reader = +z)
const BIG_READING: Gravity = [8, 0, 5.6]; // unfolded inner screen whose top is +x (offset 90)

/** Simulated foldable phone with switchable screen dimensions, orientation angle, and devicemotion stream. */
function makePhone(initial: { sw: number; sh: number; angle?: number; storage?: Record<string, string> }) {
  const mem = new Map<string, string>(Object.entries(initial.storage ?? {}));
  const winListeners = new Map<string, Set<Listener>>();
  const oriListeners = new Set<Listener>();
  let sw = initial.sw;
  let sh = initial.sh;
  let angle = initial.angle ?? 0;

  const orientation = {
    get angle() { return angle; },
    addEventListener: (_type: string, fn: Listener) => oriListeners.add(fn),
    removeEventListener: (_type: string, fn: Listener) => oriListeners.delete(fn),
  };

  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
  });
  vi.stubGlobal('screen', {
    get width() { return sw; },
    get height() { return sh; },
    orientation,
  });
  vi.stubGlobal('innerWidth', sw);
  vi.stubGlobal('innerHeight', sh);
  vi.stubGlobal('DeviceMotionEvent', class {});
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/130' });
  vi.stubGlobal('addEventListener', (type: string, fn: Listener) => {
    let set = winListeners.get(type);
    if (!set) { set = new Set(); winListeners.set(type, set); }
    set.add(fn);
  });
  vi.stubGlobal('removeEventListener', (type: string, fn: Listener) => {
    winListeners.get(type)?.delete(fn);
  });

  function emit(type: string, event: unknown = {}) {
    for (const fn of [...(winListeners.get(type) ?? [])]) fn(event);
  }

  function motionSample(g: Gravity, t: number) {
    emit('devicemotion', {
      accelerationIncludingGravity: { x: g[0], y: g[1], z: g[2] },
      acceleration: null,
      rotationRate: null,
      timeStamp: t,
    });
  }

  function burst(g: Gravity, from = 1000, step = 40, count = 6) {
    for (let i = 0; i < count; i++) motionSample(g, from + i * step);
  }

  function setScreen(nextW: number, nextH: number, nextAngle = 0, freezeScreenObj = false) {
    if (!freezeScreenObj) {
      sw = nextW;
      sh = nextH;
    }
    angle = nextAngle;
    vi.stubGlobal('innerWidth', nextW);
    vi.stubGlobal('innerHeight', nextH);
    emit('resize');
  }

  function turn(nextAngle: number, nextW = sw, nextH = sh) {
    angle = nextAngle;
    sw = nextW;
    sh = nextH;
    vi.stubGlobal('innerWidth', nextW);
    vi.stubGlobal('innerHeight', nextH);
    for (const fn of [...oriListeners]) fn({});
    emit('orientationchange');
    emit('resize');
  }

  return {
    mem,
    motionSample,
    burst,
    setScreen,
    turn,
    async load() {
      vi.resetModules();
      return await import('./sensors.svelte');
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { orientation?: number }).orientation;
});

describe('Heads Down. foldable display frames', () => {
  it('keeps the unfolded big screen offset from breaking the folded baby cover screen', async () => {
    const phone = makePhone({ sw: 716, sh: 832, angle: 0 });
    const sensors = await phone.load();

    // Play on the unfolded big screen whose top is sensor +x (offset 90).
    expect(await sensors.startMotion(true)).toBe(true);
    phone.burst(BIG_READING, 1000);
    expect(sensors.motion.offset).toBe(90);
    sensors.pinUpright();
    expect(sensors.stageRotation()).toBe(0);
    sensors.stopMotion();

    // Fold to the baby cover screen (natural portrait, offset 0) and lift quickly before Start sampling completes.
    phone.setScreen(344, 882, 0);
    expect(await sensors.startMotion(true)).toBe(true);
    expect(sensors.motion.offset).toBe(0);

    // Even if the player moves during Start (window rejected) and holds sideways on their forehead with portrait lock:
    phone.motionSample([0, 8, 5.6], 2000);
    phone.motionSample([5, 5, 5], 2060);
    phone.motionSample([G, 0, 0], 2120);
    phone.motionSample([G, 0, 0], 2180);
    // Steady sideways on forehead (right edge up, page stayed portrait): stage rotates +90 to read upright.
    phone.motionSample([G, 0, 0], 2700);
    sensors.pinUpright();
    expect(sensors.stageRotation()).toBe(90);
    sensors.stopMotion();

    // Unfolding back to the big screen restores its saved offset 90.
    phone.setScreen(716, 832, 0);
    expect(await sensors.startMotion(false)).toBe(true);
    expect(sensors.motion.offset).toBe(90);
    sensors.stopMotion();
  });

  it('switches orientation frame immediately when folded mid-round even though screenAngle stays 0', async () => {
    const phone = makePhone({ sw: 716, sh: 832, angle: 0 });
    const sensors = await phone.load();

    expect(await sensors.startMotion(true)).toBe(true);
    phone.burst(BIG_READING, 1000);
    expect(sensors.motion.offset).toBe(90);

    // Fold to the baby cover screen while motion is live (both screens report angle 0).
    phone.setScreen(344, 882, 0);
    expect(sensors.motion.offset).toBe(0);
    expect(sensors.motion.angle).toBe(0);

    // Hold sideways with right edge up while portrait-locked: upright (+90), not stuck at 0° sideways.
    phone.motionSample([G, 0, 0], 2000);
    sensors.pinUpright();
    expect(sensors.stageRotation()).toBe(90);
    sensors.stopMotion();
  });

  it('ignores a poisoned legacy global forehead:pageOffset left from an older version', async () => {
    const phone = makePhone({
      sw: 344,
      sh: 882,
      angle: 0,
      storage: { 'forehead:pageOffset': '90' },
    });
    const sensors = await phone.load();
    expect(sensors.motion.offset).toBe(0);
  });

  it('learns offset quickly (~160 ms) and does not let an early landscape lock corrupt it', async () => {
    const phone = makePhone({ sw: 344, sh: 882, angle: 0 });
    const sensors = await phone.load();

    expect(await sensors.startMotion(true)).toBe(true);
    phone.motionSample(READING, 1000);
    phone.motionSample(READING, 1040);
    // enterPlayMode() locks landscape at 80 ms while the player is still reading upright.
    phone.turn(90, 882, 344);
    phone.motionSample(READING, 1080);
    phone.motionSample(READING, 1120);
    phone.motionSample(READING, 1160);

    expect(sensors.motion.offset).toBe(0);
    expect(sensors.motion.angle).toBe(90);

    // Now on the forehead sideways matching landscape angle 90: no extra rotation needed.
    phone.motionSample([G, 0, 0], 1700);
    sensors.pinUpright();
    expect(sensors.stageRotation()).toBe(0);
    sensors.stopMotion();
  });

  it('does not falsely flip axisSign on an offset-180 foldable with positive z, but flips it on inverted iOS axes', async () => {
    // Foldable inner screen with offset 180 and normal spec +z (held nearly vertical while reading).
    const phone = makePhone({ sw: 716, sh: 832, angle: 0 });
    const sensors = await phone.load();
    expect(await sensors.startMotion(true)).toBe(true);
    phone.burst([0, -9.6, 1.8], 1000);
    expect(sensors.axisSign()).toBe(1);
    expect(sensors.motion.offset).toBe(180);
    sensors.stopMotion();

    // Switch to a cover screen with genuinely inverted axes (negative y AND negative z).
    phone.setScreen(344, 882, 0);
    expect(await sensors.startMotion(true)).toBe(true);
    phone.burst([0, -8, -5.6], 2000);
    expect(sensors.axisSign()).toBe(-1);
    expect(sensors.motion.offset).toBe(0);
    sensors.stopMotion();

    // Unfolding back keeps the inner screen's sign = 1 and offset = 180 untouched.
    phone.setScreen(716, 832, 0);
    expect(await sensors.startMotion(false)).toBe(true);
    expect(sensors.axisSign()).toBe(1);
    expect(sensors.motion.offset).toBe(180);
    sensors.stopMotion();
  });

  it('does not overcorrect by 90° when going from small screen to large screen (iPhone Duo)', async () => {
    // Start on small outer screen (portrait, offset 0).
    const phone = makePhone({ sw: 360, sh: 524, angle: 0 });
    const sensors = await phone.load();
    expect(await sensors.startMotion(true)).toBe(true);
    phone.burst(READING, 1000);
    expect(sensors.motion.offset).toBe(0);
    expect(sensors.stageRotation()).toBe(0);

    // Unfold to large inner screen while live, even if iOS WebKit keeps screen.width/height stale
    // at the small screen size and the hinge wobbles briefly before settling on offset-90 gravity.
    phone.setScreen(720, 1048, 0, /* freezeScreenObj */ true);
    expect(sensors.stageRotation()).toBe(0);

    // First 160 ms has hinge opening jolt -> must NOT jump 90°, retries once settled.
    phone.motionSample([2, 6, 7], 2000);
    phone.motionSample([7, 2, 6], 2080);
    phone.motionSample([9, 0, 3], 2160);
    expect(sensors.stageRotation()).toBe(0);

    // Now held steady on large screen (tilted back ~45° past UprightTracker's vertical band!).
    const tiltedLarge: Gravity = [6.9, 0, 6.9];
    phone.burst(tiltedLarge, 2240, 40, 6);
    expect(sensors.motion.offset).toBe(90);
    expect(sensors.motion.edge).toBe(90);
    expect(sensors.stageRotation()).toBe(0);

    // Even 600 ms later (past UprightTracker's 450 ms hold), large screen stays at 0° upright!
    phone.motionSample([G, 0, 0], 2900);
    phone.motionSample([G, 0, 0], 3500);
    expect(sensors.stageRotation()).toBe(0);
    sensors.stopMotion();
  });

  it('does not jump 90° when Start learns offset 90 on a tilted-back large screen or when OS auto-rotates', async () => {
    const phone = makePhone({ sw: 720, sh: 1048, angle: 0 });
    const sensors = await phone.load();

    // Tapped Start while holding the large screen tilted back ~45° (|g[2]/g| > 0.6).
    expect(await sensors.startMotion(true)).toBe(true);
    const tiltedLarge: Gravity = [6.9, 0, 6.9];
    phone.motionSample(tiltedLarge, 1000);
    expect(sensors.stageRotation()).toBe(0); // initially upright
    phone.burst(tiltedLarge, 1040, 40, 5); // finishes 160 ms SignWindow -> learns offset 90
    expect(sensors.motion.offset).toBe(90);
    expect(sensors.stageRotation()).toBe(0); // stays upright, does NOT jump to -90°

    // Rotating the large screen 90° while tilted back and OS auto-rotating stays at 0° immediately.
    phone.motionSample([0, -6.9, 6.9], 1600);
    phone.turn(90, 1048, 720);
    expect(sensors.stageRotation()).toBe(0);
    sensors.stopMotion();
  });

  it('never twists an already-landscape large screen by 90° even if Start sampling misses', async () => {
    // Small cover screen (360x524) -> unfolded wide landscape large screen (720x524).
    const phone = makePhone({ sw: 360, sh: 524, angle: 0 });
    const sensors = await phone.load();
    expect(await sensors.startMotion(true)).toBe(true);
    phone.burst(READING, 1000);
    sensors.stopMotion();

    // Unfold to 720x524 landscape, tap Start while flat (learnOffset returns null), then hold upright.
    phone.setScreen(720, 524, 0);
    expect(await sensors.startMotion(true)).toBe(true);
    phone.burst([0, 0, G], 2000); // flat: cannot measure offset
    // UprightTracker sees sensor +x up (90° offset from angle 0): landscape viewport must stay 0°, never twist ±90°.
    phone.motionSample([G, 0, 0], 2500);
    phone.motionSample([G, 0, 0], 3100);
    expect(sensors.stageRotation()).toBe(0);
    // Upside-down (180°) in locked landscape still flips cleanly when offset is known.
    phone.motionSample([0, -G, 0], 3700);
    phone.motionSample([0, -G, 0], 4300);
    expect(sensors.stageRotation()).toBe(180);
    sensors.stopMotion();
  });
});
