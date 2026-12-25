// Where things are around a card table: seats on the big screen's oval, and which way a card comes
// from when somebody plays it.

/** The first seat is at the bottom, the others go round clockwise. */
const angle = (i: number, n: number): number => Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, n);

/** A seat's middle, in % of the table's box. */
export const seatSpot = (i: number, n: number): { x: number; y: number } => ({ x: 50 + 41 * Math.cos(angle(i, n)), y: 50 + 39 * Math.sin(angle(i, n)) });

/** From the middle of the big table towards a seat, in px: where its cards fly in from. */
export const seatWay = (i: number, n: number): { x: number; y: number } => ({ x: Math.round(300 * Math.cos(angle(i, n))), y: Math.round(200 * Math.sin(angle(i, n))) });

/** The same on a player's own screen: they sit below, the others along the top. */
export const rivalWay = (i: number, n: number): { x: number; y: number } => (i < 0 ? { x: 0, y: 180 } : { x: Math.round((i - (n - 1) / 2) * 100), y: -110 });
