// Where the seats are around the big screen's oval.

/** The first seat is at the bottom, the others go round clockwise. */
const angle = (i: number, n: number): number => Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, n);

/** A seat's middle, in % of the table's box. */
export const seatSpot = (i: number, n: number): { x: number; y: number } => ({ x: 50 + 41 * Math.cos(angle(i, n)), y: 50 + 39 * Math.sin(angle(i, n)) });
