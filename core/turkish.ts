// Turkish draughts (dama) on all 64 squares of an 8x8 board. Rules of the Turkish federation (TUDAF, Türk Daması Kuralları):
// a man goes one square forward or sideways and captures the same way, a king goes and captures any distance along ranks and files.
// The longest capture is compulsory, whichever piece makes it. A piece that is taken leaves the board at once, so the way over its square
// is free for the rest of the capture; a king may not turn back by 180 degrees. A man that reaches the last row in a capture goes on as a man.
import type { Position, Move } from './rules';

const W = 4, E = 5, N = 6, S = 7; // directions in Geometry.nb
const BACK = [0, 0, 0, 0, E, W, S, N];

export function turkishMoves(p: Position): Move[] {
  const g = p.geo, b = p.board, me = p.turn, king = me.toUpperCase(), found: Move[] = [];
  const men = me === 'w' ? [W, E, N] : [W, E, S], ALL = [W, E, N, S];
  let longest = 0;
  for (let s = 1; s <= g.squares; s++) {
    const c = b[s];
    if (c !== me && c !== king) continue;
    b[s] = '';
    search(s, s, c === king, 0, [], []);
    b[s] = c;
  }
  if (found.length) return found.filter(m => m.captured.length === longest);

  for (let s = 1; s <= g.squares; s++) {
    if (b[s] === me) { for (const d of men) { const t = g.nb[s][d]; if (t && !b[t]) found.push({ from: s, to: t, path: [t], captured: [] }); } }
    else if (b[s] === king) for (const d of ALL) for (let t = g.nb[s][d]; t && !b[t]; t = g.nb[t][d]) found.push({ from: s, to: t, path: [t], captured: [], king: true });
  }
  return found;

  function search(from: number, at: number, isKing: boolean, came: number, taken: number[], path: number[]) {
    let any = false;
    for (const d of isKing ? ALL : men) {
      if (came && d === BACK[came]) continue;
      let v = g.nb[at][d];
      if (isKing) while (v && !b[v]) v = g.nb[v][d];
      if (!v || !b[v] || b[v] === me || b[v] === king) continue;
      const c = b[v];
      b[v] = '';
      for (let l = g.nb[v][d]; l && !b[l]; l = isKing ? g.nb[l][d] : 0) { any = true; search(from, l, isKing, d, taken.concat(v), path.concat(l)); }
      b[v] = c;
    }
    if (any || !taken.length) return;
    longest = Math.max(longest, taken.length);
    if (taken.length === longest) found.push({ from, to: at, path, captured: taken, king: isKing });
  }
}

/** One piece each is a draw, unless the side to move can take the other's last piece. */
export function turkishDrawn(p: Position): boolean {
  let w = 0, b = 0;
  for (const c of p.board) if (c) { if (c === 'w' || c === 'W') w++; else b++; }
  return w === 1 && b === 1 && !p.legalMoves().some(m => m.captured.length);
}
