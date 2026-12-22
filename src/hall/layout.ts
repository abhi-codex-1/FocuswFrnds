/**
 * The hall as plain data: every row and seat, worked out from HALL. No three.js in here.
 *
 * Metres, Y up. The screen stands at z = 0 facing +Z. Rows are arcs round a point behind the
 * screen, so a seat is a radius and an angle from that point; angle grows to the right as seen
 * by someone facing the screen.
 */
export const HALL = {
  apexZ: -36,
  height: 20,
  screen: { width: 24, height: 13.5, bottom: 2.3 },
  stage: { from: 33, to: 39.5, height: 0.9 },
  firstRow: 46,
  seatAngle: 21 * (Math.PI / 180),
  wallAngle: 22.6 * (Math.PI / 180),
  sectionsPerTier: 4,
  /** 100 seats: five rows of twenty, in roomy recliners with a little table between each pair. */
  seatsPerSection: 5,
  seatSpacing: 1.45,
  /** Recliners are wider and deeper than the plain chair the model is drawn at, and a little taller. */
  chairScale: { across: 1.35, up: 1.1 },
  aisle: 1.3,
  eye: 1.3,
  /** How far each sightline must clear the head in front. */
  clear: 0.13,
  tiers: [
    { name: 'Stalls', rows: 3, depth: 2.2, minRise: 0.35, gap: 0, lift: 0 },
    { name: 'Circle', rows: 2, depth: 2.2, minRise: 0.6, gap: 1.8, lift: 2.2 },
  ],
} as const;

export interface Seat {
  index: number;
  /** Row across the whole hall, front to back. */
  hallRow: number;
  /** Position in that row across all sections, left to right. */
  hallCol: number;
  section: number;
  row: number;
  number: number;
  angle: number;
  x: number;
  y: number;
  z: number;
}

export interface Row {
  tier: number;
  row: number;
  /** Radius of the front edge of the step. */
  r: number;
  depth: number;
  y: number;
  seats: Seat[];
}

export interface Section {
  id: string;
  tier: number;
  a0: number;
  a1: number;
  seats: Seat[];
}

export type Direction = 'left' | 'right' | 'back' | 'forward';

export function polar(r: number, a: number): [number, number] {
  return [r * Math.sin(a), HALL.apexZ + r * Math.cos(a)];
}

function build() {
  const rows: Row[] = [];
  const sections: Section[] = [];
  const seats: Seat[] = [];
  const per = HALL.sectionsPerTier;
  const step = (2 * HALL.seatAngle) / per;
  const { bottom } = HALL.screen;

  let r: number = HALL.firstRow;
  let y = 0;
  HALL.tiers.forEach((tier, ti) => {
    r += tier.gap;
    y += tier.lift;
    for (let s = 0; s < per; s++) {
      const a0 = -HALL.seatAngle + s * step;
      sections.push({ id: String((ti + 1) * 100 + s + 1), tier: ti, a0, a1: a0 + step, seats: [] });
    }
    for (let i = 0; i < tier.rows; i++) {
      if (i > 0) {
        // Lift this row until its view of the screen's bottom edge passes over the row in front.
        const front = r - tier.depth / 2 + HALL.apexZ;
        const headInFront = y + HALL.eye + HALL.clear;
        const needed = bottom + ((headInFront - bottom) * (front + tier.depth)) / front - HALL.eye;
        y = Math.max(y + tier.minRise, needed);
      }
      const row: Row = { tier: ti, row: i + 1, r, depth: tier.depth, y, seats: [] };
      const seatR = r + tier.depth * 0.56;
      for (let s = 0; s < per; s++) {
        const section = sections[ti * per + s];
        const usable = (section.a1 - section.a0) * seatR - HALL.aisle;
        const n = HALL.seatsPerSection;
        const gap = Math.min(HALL.seatSpacing, usable / n);
        const mid = (section.a0 + section.a1) / 2;
        for (let k = 0; k < n; k++) {
          const angle = mid + ((k - (n - 1) / 2) * gap) / seatR;
          const [x, z] = polar(seatR, angle);
          const seat: Seat = {
            index: seats.length, hallRow: rows.length, hallCol: row.seats.length,
            section: ti * per + s, row: i + 1, number: k + 1, angle, x, y, z,
          };
          seats.push(seat);
          row.seats.push(seat);
          section.seats.push(seat);
        }
      }
      rows.push(row);
      r += tier.depth;
    }
  });
  // A walkway behind the last row.
  return { rows, sections, seats, backR: r + 4 };
}

export const hall = build();

export function neighbour(seat: Seat, dir: Direction): Seat | null {
  if (dir === 'left' || dir === 'right') {
    return hall.rows[seat.hallRow].seats[seat.hallCol + (dir === 'left' ? -1 : 1)] ?? null;
  }
  const row = hall.rows[seat.hallRow + (dir === 'back' ? 1 : -1)];
  if (!row) return null;
  return row.seats.reduce((best, s) => (Math.abs(s.angle - seat.angle) < Math.abs(best.angle - seat.angle) ? s : best));
}

export function seatCode(s: Seat): string {
  return `S-${hall.sections[s.section].id}-R${s.row}-N${s.number}`;
}

export function parseSeat(code: string): Seat | null {
  const m = /^#?S-(\d+)-R(\d+)-N(\d+)$/.exec(code);
  if (!m) return null;
  const section = hall.sections.find((s) => s.id === m[1]);
  return section?.seats.find((s) => s.row === +m[2] && s.number === +m[3]) ?? null;
}
