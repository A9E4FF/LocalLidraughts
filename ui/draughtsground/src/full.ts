// Boards where every square is used: Dameo and Turkish draughts (8x8) and Altai draughts (7x14, with a fortress of 3x3 and a gate of one field at both ends).
// Positions are [column, row], both from 1, as seen by White; fields are numbered row by row from the top left.
import * as cg from './types'

interface Full { pos: cg.Pos[]; at: { [pos: string]: number } }
const cache: { [name: string]: Full } = {};

function span(name: string, row: number): [number, number] {
  if (name !== 'altai') return [1, 8];
  return row === 4 || row === 11 ? [4, 4] : row < 4 || row > 11 ? [3, 5] : [1, 7];
}
function full(s: cg.BoardSize): Full {
  const name = s[2]!;
  if (!cache[name]) {
    const f: Full = cache[name] = { pos: [[0, 0]], at: {} };
    for (let y = 1; y <= s[1]; y++) for (let [x, last] = span(name, y); x <= last; x++) { f.at[x + ',' + y] = f.pos.length; f.pos.push([x, y]); }
  }
  return cache[name];
}
/** Boards whose squares are always called a1 to h8. */
export const isNamed = (name?: string) => name === 'dameo' || name === 'turkish';
export const isFull = (s: cg.BoardSize) => !!s[2];
export const fullFields = (s: cg.BoardSize) => full(s).pos.length - 1;
export const fullPos = (field: number, s: cg.BoardSize): cg.Pos => { const p = full(s).pos[field] || [0, 0]; return [p[0], p[1]]; };
/** Number of the field, undefined where the board has none. */
export const fullField = (pos: cg.Pos, s: cg.BoardSize): number | undefined => full(s).at[pos[0] + ',' + pos[1]];
/** Dameo and Turkish draughts: a1 to h8 and back; 0 when the text is no such name. */
export const fieldOfName = (t: string) => /^[a-h][1-8]$/.test(t) ? (8 - +t[1]) * 8 + t.charCodeAt(0) - 96 : 0;
export const algebraicName = (field: number) => 'abcdefgh'[(field - 1) % 8] + (8 - Math.floor((field - 1) / 8));
