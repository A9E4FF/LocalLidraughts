// Artamonov's checkers ("Odnocvetnie Shashki", one-colour checkers) on the 32 dark squares of an 8x8 board, as described on
// https://checkers.fandom.com/wiki/Odnocvetnie_Shashki_(1). All pieces have one colour and belong to both players: on the board they
// are all 'w' and 'W'. Men move and capture diagonally forward, seen from the player who moves; kings fly. A piece that the opponent has
// just moved may not be moved, but it may be taken. Capturing is compulsory, any capture may be chosen and has to be played to its end.
// What was taken leaves the board after the move; a man that reaches the last row in a capture goes on as a king. Whoever has taken more
// pieces when the side to move cannot move has won, and with 4 pieces or less the game lasts 15 more moves by each side.
import type { Position, Move } from './rules';

/** Pieces taken by each side, the square of the piece that was moved last (0: none) and the half-moves made with 4 pieces or less. */
export interface Taken { w: number; b: number; last: number; late: number }
export const FEW = 4, LATE = 30;
export const noneTaken = (): Taken => ({ w: 0, b: 0, last: 0, late: 0 });
export const artamonovFen = (t: Taken) => `:T${t.w},${t.b},${t.last},${t.late}`;
export function readTaken(part: string): Taken | undefined {
  const m = part.match(/^T(\d+),(\d+),(\d+),(\d+)$/);
  return m ? { w: +m[1], b: +m[2], last: +m[3], late: +m[4] } : undefined;
}
export const pieces = (p: Position) => { let n = 0; for (const c of p.board) if (c) n++; return n; };

export function artamonovMoves(p: Position): Move[] {
  const g = p.geo, b = p.board, out: Move[] = [], forward = p.turn === 'w' ? [0, 1] : [2, 3], ALL = [0, 1, 2, 3], lastRow = p.turn === 'w' ? 0 : 7;
  if (p.taken.late >= LATE) return out;
  for (let s = 1; s <= g.squares; s++) {
    const c = b[s];
    if (!c || s === p.taken.last) continue;
    b[s] = '';
    search(s, s, c === 'W', [], [], c === 'W');
    b[s] = c;
  }
  if (out.length) return out;
  for (let s = 1; s <= g.squares; s++) {
    if (!b[s] || s === p.taken.last) continue;
    const king = b[s] === 'W';
    for (const d of king ? ALL : forward) for (let t = g.nb[s][d]; t && !b[t]; t = king ? g.nb[t][d] : 0) out.push(king ? { from: s, to: t, path: [t], captured: [], king } : { from: s, to: t, path: [t], captured: [] });
  }
  return out;

  /** Where a piece on `at` lands behind the next piece in direction `d`: [the piece, landing squares]. */
  function jump(at: number, king: boolean, d: number, taken: number[]): [number, number[]] {
    let v = g.nb[at][d];
    if (king) while (v && !b[v]) v = g.nb[v][d];
    const lands: number[] = [];
    if (v && b[v] && !taken.includes(v)) for (let l = g.nb[v][d]; l && !b[l]; l = king ? g.nb[l][d] : 0) lands.push(l);
    return [v, lands];
  }
  function search(from: number, at: number, king: boolean, taken: number[], path: number[], wasKing: boolean) {
    let any = false;
    for (const d of king ? ALL : forward) {
      let [v, lands] = jump(at, king, d, taken);
      if (!lands.length) continue;
      const t2 = taken.concat(v);
      if (king && lands.length > 1) { // it has to stop where it can go on capturing, if there is such a square
        const on = lands.filter(l => ALL.some(e => jump(l, true, e, t2)[1].length));
        if (on.length) lands = on;
      }
      any = true;
      for (const l of lands) search(from, l, king || g.row[l] === lastRow, t2, path.concat(l), wasKing);
    }
    if (!any && taken.length) out.push({ from, to: at, path, captured: taken, king: wasKing });
  }
}

/** The state after a move by `turn`; `left`: pieces on the board after it, `had`: before it. */
export function afterMove(t: Taken, turn: 'w' | 'b', m: Move, had: number): Taken {
  const left = had - m.captured.length;
  return { ...t, [turn]: t[turn] + m.captured.length, last: m.to, late: left <= FEW && had <= FEW ? t.late + 1 : 0 };
}
