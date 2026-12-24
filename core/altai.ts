// Altai draughts (shatra) on 62 fields: 1-9 Black's fortress, 10 its gate, 11-52 the main board (six rows of seven), 53 White's gate, 54-62 White's
// fortress. The rules are the user's text "ALTAI SHATRA.txt" (2026-12-23). Pieces: shatra 'w', batyr 'W', biy 'w+'.
// What that text leaves open is decided here:
//  - start position and numbering as on github.com/Arunat-25/Shatra;
//  - a shatra never enters its own gate or fortress from the main board (as there); inside its fortress a shatra of the reserve can only capture or be entered;
//  - "may decline or stop at a gate" holds for a piece that stands on, or lands on, field 10 or 53;
//  - a biy that can capture need not, but then it has to make another move itself, unless a shatra or batyr is obliged to capture.
import type { Position, Move, Color } from './rules';

export const GATES = [10, 53];
/** `jump`: the biy has not moved yet. `at`/`back`: this shatra has just gone sideways from `back` to `at` and may not return at once. */
export interface AltaiSide { jump: boolean; at: number; back: number }
export type AltaiState = Record<Color, AltaiSide>;
export const altaiStart = (): AltaiState => ({ w: { jump: true, at: 0, back: 0 }, b: { jump: true, at: 0, back: 0 } });

const FORTRESS = { w: [54, 62], b: [1, 9] }, HALF = { w: [32, 52], b: [11, 31] }, HOME = { w: 53, b: 10 };
const within = (s: number, r: number[]) => s >= r[0] && s <= r[1];
const ownPart = (c: Color, s: number) => s === HOME[c] || within(s, FORTRESS[c]);
/** Fields where a shatra becomes a batyr. */
export const altaiCrown = (c: Color, s: number) => (c === 'w' ? s <= 3 : s >= 60);

export function altaiMoves(p: Position): Move[] {
  const g = p.geo, b = p.board, me = p.turn, foe: Color = me === 'w' ? 'b' : 'w', king = me.toUpperCase(), biy = me + '+';
  const mine = (s: number) => b[s] === me || b[s] === king || b[s] === biy;
  if (!b.includes(biy as any)) return []; // the biy has been taken: the game is over
  const side = p.altai[me], reserve = b.some((c, s) => c === me && within(s, FORTRESS[me]));

  const caps: Move[] = [];
  let obliged = false, biyCaptures = false, wasKing = false;
  for (let s = 1; s <= g.squares; s++) {
    if (!b[s] || !mine(s)) continue;
    const c = b[s], n = caps.length;
    b[s] = ''; wasKing = c === king;
    search(s, s, c, [], []);
    b[s] = c;
    if (caps.length === n) continue;
    if (c === biy) biyCaptures = true;
    else if (!GATES.includes(s)) obliged = true;
  }
  if (obliged) return caps;

  const quiet: Move[] = [], seen = new Set<number>();
  const add = (from: number, to: number) => { const k = from * 64 + to; if (!seen.has(k)) { seen.add(k); quiet.push({ from, to, path: [to], captured: [], king: b[from] === king }); } };
  const jump = (from: number, r: number[]) => { for (let t = r[0]; t <= r[1]; t++) if (!b[t]) add(from, t); };
  let next = 0; // the shatra of the reserve whose turn it is: White from 54 up, Black from 9 down
  for (let i = 0; i < 9 && !next; i++) { const s = me === 'w' ? 54 + i : 9 - i; if (b[s] === me) next = s; }
  const steps = me === 'w' ? [6, 0, 1, 4, 5] : [7, 2, 3, 4, 5];
  for (let s = 1; s <= g.squares; s++) {
    if (!b[s] || !mine(s) || (biyCaptures && b[s] !== biy)) continue;
    if (b[s] === me) {
      if (within(s, FORTRESS[me])) { if (s === next) jump(s, HALF[me]); continue; }
      for (const d of steps) {
        const t = g.nb[s][d];
        if (t && !b[t] && !(side.at === s && side.back === t)) add(s, t);
      }
    } else for (let d = 0; d < 8; d++) {
      for (let t = g.nb[s][d]; t && !b[t]; t = b[s] === king ? g.nb[t][d] : 0) { if (reserve && ownPart(me, t)) break; add(s, t); }
    }
    if (b[s] === biy && s === HOME[me] && side.jump) jump(s, HALF[me]);
    if (within(s, FORTRESS[foe])) jump(s, HALF[foe]);
  }
  return caps.concat(quiet);

  function search(from: number, at: number, piece: string, taken: number[], path: number[]) {
    let any = false;
    for (let d = 0; d < 8; d++) {
      let v = g.nb[at][d];
      if (piece === king) while (v && !b[v]) v = g.nb[v][d];
      if (!v || !b[v] || mine(v) || taken.includes(v)) continue;
      for (let l = g.nb[v][d]; l && !b[l]; l = piece === king ? g.nb[l][d] : 0) {
        if (ownPart(me, l) && (piece === me ? !ownPart(me, at) : reserve)) continue;
        const t2 = taken.concat(v), p2 = path.concat(l);
        any = true;
        if (b[v] === foe + '+') { caps.push({ from, to: l, path: p2, captured: t2, king: wasKing }); continue; } // taking the biy ends the game
        search(from, l, piece === me && altaiCrown(me, l) ? king : piece, t2, p2);
      }
    }
    if (taken.length && (!any || GATES.includes(at))) caps.push({ from, to: at, path, captured: taken, king: wasKing });
  }
}
