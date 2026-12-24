// Deeper searches for endgames in the game report, and one consistent story about forced wins along a game.
import { pieceCount } from './judge';

export interface Plan { depth: number; ms: number; untilWin: boolean; settled?: number /* depth at which one won line is enough */ }
export const FEWER = 7, FEWEST = 5;                 // an endgame has fewer pieces than this on each side
const DEEPER = 6, AT_LEAST = 24, DEEPEST = 60;      // depths
const NORMAL_MS = 90000, ENDGAME_MS = 10000, WIN_MS = 20000, TIRED_MS = 5000;
export const WIN_BUDGET = 120000;                   // after this long on positions with the fewest pieces, each gets TIRED_MS and no more depth than the rest of the endgame

/** How to search a position for the report. `base`: the depth for the rest of the game; `spent`: ms used so far on positions where a win is looked for. */
export function searchPlan(fen: string, base: number, spent = 0): Plan {
  const n = Math.max(...pieceCount(fen)); // the side with more pieces counts
  const settled = Math.max(base + DEEPER, AT_LEAST);
  if (n < FEWEST) return spent < WIN_BUDGET ? { depth: DEEPEST, ms: WIN_MS, untilWin: true, settled } : { depth: settled, ms: TIRED_MS, untilWin: true, settled };
  if (n < FEWER) return { depth: settled, ms: ENDGAME_MS, untilWin: false, settled };
  return { depth: base, ms: NORMAL_MS, untilWin: false };
}
/** Is the search deep enough? `ev` has the lines that are needed. In an endgame a decided position needs no more depth. */
export function enough(plan: Plan, ev: { depth: number; pvs: { win?: number; depth?: number }[] }): boolean {
  if (ev.depth >= plan.depth) return true;
  const [first, second] = ev.pvs;
  if (!plan.settled || !first.win || ev.depth < (first.depth || 0)) return false;
  return !second || !!second.win || ev.depth >= plan.settled; // else a second winning move could be missed, and the first be called the only one
}
export const isEndgame = (fen: string) => Math.max(...pieceCount(fen)) < FEWER;

interface Pv { moves: string[]; cp?: number; win?: number; depth?: number }
interface Ev { fen: string; pvs: Pv[]; cp?: number; win?: number; depth: number }
/** A position of the game with its evaluation. Scores are White's: win = 5: White wins in 5 moves, -5: Black does. */
export interface Step { white: boolean /* to move */; ev?: Ev | null }

// a win in moves, counted by the winner, and the same in half-moves from a position
const plies = (win: number, whiteToMove: boolean) => 2 * Math.abs(win) - (win > 0 === whiteToMove ? 1 : 0);
const moves = (p: number) => Math.max(1, Math.ceil(p / 2));

const value = (p: Pv) => (p.win ? (p.win > 0 ? 1e6 : -1e6) - p.win * 100 : p.cp || 0);
function withLines(ev: Ev, pvs: Pv[]): Ev { return { ...ev, pvs, cp: pvs[0].cp, win: pvs[0].win }; }

/**
 * Searches of neighbouring positions end at different depths, so one can see a win that the other has missed. That
 * would show a fault where there is none. A win found later in the game also holds for the move that led there, and a
 * win that follows from the move played also holds after it. `line`: positions of the game, in order; `is(i, text)`: is
 * this engine move the one played in position i? `text(i)`: that move as the engine writes it. Returns the evaluations.
 */
export function agree(line: Step[], is: (i: number, text: string) => boolean, text: (i: number) => string): (Ev | null | undefined)[] {
  const evs = line.map(s => s.ev), known = line.map((_, i) => i).filter(i => evs[i] && evs[i]!.pvs.length);
  // forced moves have no evaluation of their own: `j` is the next position that has one, all moves between were played
  for (let k = known.length - 2; k >= 0; k--) {
    const i = known[k], j = known[k + 1], next = evs[j]!, w = next.pvs[0].win;
    if (!w || !joined(evs, i, j)) continue;
    const at = evs[i]!.pvs.findIndex(p => !!p.moves[0] && is(i, p.moves[0])), mine = w > 0 === line[i].white;
    if (at < 0 && !mine) continue; // a losing move the engine did not consider
    const old = at < 0 ? undefined : evs[i]!.pvs[at].win;
    if (old && old > 0 === w > 0) continue;
    const between: string[] = []; for (let x = i; x < j; x++) between.push(text(x));
    const pv: Pv = { moves: between.concat(next.pvs[0].moves), win: moves(plies(w, line[j].white) + j - i) * (w > 0 ? 1 : -1), depth: next.depth };
    const pvs = evs[i]!.pvs.slice(), count = pvs.length;
    if (at < 0) pvs.push(pv); else pvs[at] = pv;
    pvs.sort((a, b) => (line[i].white ? 1 : -1) * (value(b) - value(a)));
    evs[i] = withLines(evs[i]!, pvs.slice(0, count));
  }
  for (let k = 0; k + 1 < known.length; k++) {
    const i = known[k], j = known[k + 1], next = evs[j]!;
    if (next.pvs[0].win || !joined(evs, i, j)) continue;
    const from = evs[i]!.pvs.find(p => !!p.win && !!p.moves[0] && is(i, p.moves[0]));
    if (!from) continue;
    const p = plies(from.win!, line[i].white) - (j - i);
    if (p < 1) continue;
    const rest = from.moves.slice(j - i), pv: Pv = { ...next.pvs[0], moves: rest.length ? rest : next.pvs[0].moves, cp: undefined, win: moves(p) * (from.win! > 0 ? 1 : -1) };
    evs[j] = withLines(next, [pv].concat(next.pvs.slice(1).filter(x => x.moves[0] !== pv.moves[0])));
  }
  return evs;
}
/** Only forced moves lie between i and j (marked null); a missing evaluation breaks the chain. */
function joined(evs: (Ev | null | undefined)[], i: number, j: number): boolean { for (let x = i + 1; x < j; x++) if (evs[x] !== null) return false; return true; }
