// Dameo (Christian Freeling, 2000) on all 64 squares of an 8x8 board. Rules as on PlayStrategy (strategygames, dameo/Actor.scala):
// a man goes one square straight or diagonally forward, also over an unbroken line of its own men; a king goes any distance in eight directions.
// Captures go along ranks and files only, the longest one is compulsory, and what was taken leaves the board when the move is complete.
import type { Position, Move } from './rules';

const ORTHOGONAL = [4, 5, 6, 7]; // W E N S in Geometry.nb

export function dameoMoves(p: Position): Move[] {
  const g = p.geo, b = p.board, me = p.turn, king = me.toUpperCase(), found: Move[] = [];
  let longest = 0;
  for (let s = 1; s <= g.squares; s++) {
    const c = b[s];
    if (c !== me && c !== king) continue;
    b[s] = '';
    search(s, s, c === king, [], []);
    b[s] = c;
  }
  if (found.length) return found.filter(m => m.captured.length === longest);

  const forward = me === 'w' ? [0, 6, 1] : [2, 7, 3];
  for (let s = 1; s <= g.squares; s++) {
    if (b[s] === me) for (const d of forward) {
      let t = g.nb[s][d];
      while (t && b[t] === me) t = g.nb[t][d];
      if (t && !b[t]) found.push({ from: s, to: t, path: [t], captured: [] });
    } else if (b[s] === king) for (let d = 0; d < 8; d++) {
      for (let t = g.nb[s][d]; t && !b[t]; t = g.nb[t][d]) found.push({ from: s, to: t, path: [t], captured: [], king: true });
    }
  }
  return found;

  function search(from: number, at: number, isKing: boolean, taken: number[], path: number[]) {
    let any = false;
    for (const d of ORTHOGONAL) {
      let v = g.nb[at][d];
      if (isKing) while (v && !b[v]) v = g.nb[v][d];
      if (!v || !b[v] || b[v] === me || b[v] === king || taken.includes(v)) continue;
      for (let l = g.nb[v][d]; l && !b[l]; l = isKing ? g.nb[l][d] : 0) { any = true; search(from, l, isKing, taken.concat(v), path.concat(l)); }
    }
    if (any || !taken.length) return;
    longest = Math.max(longest, taken.length);
    if (taken.length === longest) found.push({ from, to: at, path, captured: taken, king: isKing });
  }
}
