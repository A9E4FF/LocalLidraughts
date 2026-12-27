import { Position, Move, colorOf } from './rules';
import { Line } from './analysis';

/**
 * Move judgement. Inaccuracies, mistakes and blunders are scored as lidraughts.org does it (lidraughtsFault below).
 * "!" and "!!" are our own; for them, the graph and the accuracy a score is turned into a win percentage with a
 * logistic curve that fits our engines: scores are in men (+1.00 = one man up).
 */
export const WIN_K = 1.6;           // steepness per man
export const ONLY_GAP = 15;         // the best move is this much better than the second best: "the only good move"
export const STILL_ALIVE = 40;      // no praise for a move that leaves the player with fewer winning chances than this

export type Judgement = 'brilliant' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export const SYMBOL: Record<Judgement, string> = { brilliant: '!!', good: '!', inaccuracy: '?!', mistake: '?', blunder: '??' };
export const COLOR: Record<Judgement, string> = { brilliant: '#1baca6', good: '#5aa13a', inaccuracy: '#56b4e9', mistake: '#e69d00', blunder: '#df5353' };

export const winPct = (ms: number, k = WIN_K) => 100 / (1 + Math.exp(-k * Math.max(-30, Math.min(30, ms))));
/** Our own engines for these games know what a man more means for the result: much less than elsewhere, least in Altai draughts. */
export const winK = (variant: string) => ({ dameo: 1.2, altai: 0.3, turkish: 1.3, artamonov: 2.2, frisian8: 4.7, frisian12: 1.05, frisian14: 0.5 }[variant] || WIN_K);
/** Scores count up to this many men. */
export const mostMen = (variant: string) => (variant === 'altai' ? 25 : 10);

// ---- "?!", "?" and "??": the rules of lidraughts, for every variant ----
// From modules/analyse/src/main/Advice.scala of https://github.com/RoepStoep/lidraughts (AGPL-3.0).

/** A score for the player who moves: hundredths of a man, or a forced win (above 0) or loss (below 0). */
export interface Score { cp?: number; win?: number }
export type Fault = 'inaccuracy' | 'mistake' | 'blunder';

/** Winning chances from -1 to 1. */
const chances = (cp: number) => 2 / (1 + Math.exp(-0.004 * Math.max(-1000, Math.min(1000, cp)))) - 1;
const LOST_CHANCES: [number, Fault][] = [[0.3, 'blunder'], [0.15, 'mistake'], [0.075, 'inaccuracy']];

/** Verdict on a move that is not the engine's best one, which lidraughts never blames. */
export function lidraughtsFault(before: Score, after: Score): Fault | undefined {
  if (!before.win && !after.win) {
    const lost = chances(before.cp || 0) - chances(after.cp || 0), hit = LOST_CHANCES.find(x => lost >= x[0]);
    return hit && hit[1];
  }
  const won = (x: Score) => (x.win || 0) > 0, lost = (x: Score) => (x.win || 0) < 0;
  if (won(before) && !won(after)) { // the forced win is gone; a slower win is no fault
    const cp = after.cp || 0;
    return cp > 999 ? 'inaccuracy' : cp > 600 ? 'mistake' : 'blunder';
  }
  if (!before.win && lost(after)) { // the loss is forced now
    const cp = before.cp || 0;
    return cp < -999 ? 'inaccuracy' : cp < -600 ? 'mistake' : 'blunder';
  }
}

/** Pieces of White and Black in a FEN. */
export function pieceCount(fen: string): [number, number] {
  const n = (c: string) => { const m = fen.match(new RegExp(':' + c + '([^:]*)')); return m ? m[1].split(',').filter(Boolean).length : 0; };
  return [n('W'), n('B')];
}

// ---- "!" and "!!" ----
// Both mean: the only good move, and hard to see. What is easy to see is measured without the engine: play the move,
// let every capture that follows be made, and count the pieces. That is as far as a player looks who only counts.
//   "!!"  counting says the move loses material while another move does not, and it starts a combination in which the
//         player makes more than three moves
//   "!"   a shorter combination or a sacrifice, or counting shows another move that looks at least as good
//   none  counting alone finds the move: an even exchange that saves a piece, a plain two for one, the obvious capture

const worth = (c: string) => (c === 'W' || c === 'B' ? 3 : 1);
export function material(p: Position): number {
  if (p.variant.shared) return p.turn === 'w' ? p.taken.w - p.taken.b : p.taken.b - p.taken.w; // all pieces are common property
  let n = 0; for (const c of p.board) if (c) n += (colorOf(c) === p.turn ? 1 : -1) * worth(c); return n; }

/** The side to move has no move: 1 = it has lost, -1 = it has won, 0 = a draw (the last two in Artamonov's checkers only). */
function lostBy(p: Position): number { const w = p.winner(); return !w ? 0 : w === p.turn ? -1 : 1; }

/** Material of the side to move after all captures that follow at once. */
export function settle(p: Position, left = p.variant.shared ? 4 : 10): number { // Artamonov's checkers has captures without end
  const legal = p.legalMoves();
  if (!legal.length) return -99 * lostBy(p);
  const caps = legal.filter(m => m.captured.length);
  if (!left || !caps.length) return material(p);
  let best = caps.length < legal.length ? material(p) : -Infinity; // in Altai draughts a capture can be declined now and then
  for (const m of caps) best = Math.max(best, -settle(p.play(m), left - 1));
  return best;
}

export const sameMove = (a: Move, b: Move) => a.from === b.from && a.to === b.to && a.captured.slice().sort().join() === b.captured.slice().sort().join();

/** What a move seems to win (or lose, below 0) for someone who only counts the captures that follow at once. */
export const looks = (p: Position, m: Move): number => -settle(p.play(m)) - material(p);

export const LONG_COMBINATION = 4; // own moves in the combination, the first one and the last capture included

/**
 * How many moves the player makes in the combination that `move` starts. It goes on as long as the opponent has to
 * capture, and ends with the player's last offer or capture. `lines` are engine lines that start with `move`, the best
 * one first; where they stop too early, the captures are made as someone who counts pieces would.
 */
export function combination(start: Position, move: Move, lines: Move[][]): number {
  let p = start.play(move), n = 1, known = lines.map(l => l.slice(1));
  for (let i = 0; i < 40; i++) {
    const mine = i % 2 === 1, legal = p.legalMoves(), capture = !!legal.length && legal[0].captured.length > 0;
    if (!legal.length || (!mine && !capture)) break;
    const next = known.length && known[0].length ? known[0][0] : undefined;
    let m = next && legal.find(x => sameMove(x, next));
    if (!m) {
      if (!capture) break;
      const value = legal.map(x => -settle(p.play(x)));
      m = legal[value.indexOf(Math.max(...value))];
    }
    known = known.filter(l => l.length && sameMove(l[0], m!)).map(l => l.slice(1)).filter(l => l.length);
    p = p.play(m);
    if (mine) {
      const reply = p.legalMoves();
      if (!m.captured.length && !(reply.length && reply[0].captured.length)) break;
      n++;
    }
  }
  return n;
}

/** "!!", "!" or nothing for a move that is known to be the only good one and starts a combination of `length` moves. */
export function praise(p: Position, move: Move, length = 1): 'brilliant' | 'good' | undefined {
  const others = p.legalMoves().filter(m => !sameMove(m, move));
  if (!others.length) return;
  const own = looks(p, move), best = Math.max(...others.map(m => looks(p, m)));
  if (best < own) return;
  return own < 0 && own < best && length >= LONG_COMBINATION ? 'brilliant' : 'good';
}

/** Engine result for one position, scores for the side to move there. */
export interface Ev { best: number; second?: number; depth: number; n: number }

const cache = new Map<string, Ev>();
const ckey = (variant: string, fen: string) => variant + '|' + fen;

export function record(variant: string, fen: string, lines: Line[], depth: number | undefined, final = false) {
  if (!lines.length) return;
  const sorted = lines.slice().sort((a, b) => b.ms - a.ms);
  const ev: Ev = { best: sorted[0].ms, second: sorted[1] ? sorted[1].ms : undefined, depth: depth || 0, n: sorted.length };
  const old = cache.get(ckey(variant, fen));
  if (old && !final && (ev.depth < old.depth || (ev.depth === old.depth && ev.n < old.n))) return;
  cache.set(ckey(variant, fen), ev);
}

export function lookup(variant: string, fen: string, pos: Position): Ev | undefined {
  const e = cache.get(ckey(variant, fen));
  if (e) return e;
  if (!pos.legalMoves().length) return { best: -100 * lostBy(pos), depth: 99, n: 0 };
  return undefined;
}

export function has(variant: string, fen: string, minDepth: number, minLines: number): boolean {
  const e = cache.get(ckey(variant, fen));
  return !!e && e.depth >= minDepth && e.n >= minLines;
}

export function clear() { cache.clear(); }

/** Judge `move`, played in `parent` (position before) leading to `child`. */
export function judge(variant: string, parentFen: string, childFen: string, parent: Position, move: Move): { cls?: Judgement; loss: number } | undefined {
  const e0 = lookup(variant, parentFen, parent);
  if (!e0 || !e0.n) return;
  const child = parent.play(move);
  const e1 = lookup(variant, childFen, child);
  if (!e1) return;
  const k = winK(variant), before = winPct(e0.best, k), after = winPct(-e1.best, k);
  const loss = Math.max(0, before - after);
  const score = (ms: number): Score => (Math.abs(ms) > 80 ? { win: ms } : { cp: ms * 100 });
  let cls: Judgement | undefined = lidraughtsFault(score(e0.best), score(-e1.best));
  if (!cls && loss < 3 && e0.second !== undefined && Math.min(before, after) - winPct(e0.second, k) >= ONLY_GAP && after >= STILL_ALIVE) cls = praise(parent, move);
  return { cls, loss };
}

export interface ArrowShape { from: number; to: number; width: number; best: boolean }

/** Lichess autoShapes scaling: arrows for every line within 20% win chance of the best one, line width 12 down to 2. */
export function arrowsFor(pos: Position, lines: Line[]): ArrowShape[] {
  if (!lines.length) return [];
  const sorted = lines.slice().sort((a, b) => b.ms - a.ms), k = winK(pos.variant.key), top = winPct(sorted[0].ms, k);
  const out: ArrowShape[] = [], seen = new Set<string>();
  sorted.forEach((ln, i) => {
    const shift = (top - winPct(ln.ms, k)) / 100; // povDiff in winning chances: 0..1
    if (!(shift >= 0 && shift < 0.2)) return;
    const mv = ln.pv[0] ? pos.findSan(ln.pv[0]) : undefined;
    if (!mv) return;
    const k = mv.from + '>' + mv.to;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ from: mv.from, to: mv.to, width: Math.round(12 - shift * 50), best: i === 0 });
  });
  return out;
}
