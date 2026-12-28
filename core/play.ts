// A game against an engine without any window: moves, clocks, takebacks, the end of the game (draw rules as in lidraughts) and how
// long the engine pretends to think. src/roundsrv.ts connects it to the lidraughts game screen.
import { turkishDrawn } from './turkish';
import { Position, VARIANTS, VariantKey, Move, Color, colorOf } from './rules';

export type Think = 'none' | 'short' | 'normal' | 'long';
export interface Setup {
  variant: VariantKey;
  fen: string;            // '' = the usual starting position
  engine: string;         // id in engines.json
  engineName: string;
  depth: number;
  clock: { initial: number; increment: number } | null; // seconds; null = unlimited
  think: Think;
  color: Color;           // the user's
  book?: string;          // started from a random book position: which ones may be drawn, see src/book.ts
}
export type Status = 'started' | 'aborted' | 'mate' | 'resign' | 'draw' | 'outoftime';
export interface Times { w: number; b: number } // milliseconds left
export interface Kept { setup: Setup; moves: string[]; times: Times[]; status: Status; winner?: Color; chapter?: string }

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const pad = (n: number) => (n < 10 ? '0' + n : '' + n);
/** How a move is kept. In Altai draughts a capture and another move can have the same squares, so captures are marked there. */
const uciOf = (p: Position, m: Move) => pad(m.from) + m.path.map(pad).join('') + (p.variant.key === 'altai' && m.captured.length ? 'x' : '');

// ---- draws (scaladraughts: Standard, Frisian, Russian.scala; Brazilian follows Russian) ----
interface Count { pieces: number; kings: number }
const count = (p: Position, c: Color): Count => {
  let pieces = 0, kings = 0;
  for (const x of p.board) if (x && colorOf(x) === c) { pieces++; if (x === c.toUpperCase()) kings++; }
  return { pieces, kings };
};
const onLong = (p: Position, c?: Color) => { // pieces on the long diagonal a1-h8
  let n = 0;
  for (let s = 1; s <= p.geo.squares; s++) if (p.geo.row[s] + p.geo.col[s] === p.geo.size - 1 && p.board[s] && (!c || colorOf(p.board[s]) === c)) n++;
  return n;
};
/** `line`: positions since the last move that cannot be taken back, `limit`: half-moves after which the game is drawn. */
interface Drawing { line: string[]; limit: number; diagonal: Times }
const keyOf = (p: Position) => p.fen().replace(/:[KA][^:]*$/, '').replace(/,\d+$/, p.variant.shared ? '' : '$&'); // without counters

export function drawingAfter(before: Position, m: Move, after: Position, d: Drawing): Drawing {
  const key = keyOf(after), w = count(after, 'w'), b = count(after, 'b'), all = w.pieces + b.pieces, me = before.turn, capture = m.captured.length > 0;
  const piece = before.board[m.from], byKing = piece === 'W' || piece === 'B', promotes = !byKing && after.board[m.to] !== piece;
  const mine = me === 'w' ? w : b, first = promotes && mine.kings === 1, was = all + m.captured.length;
  const next = (limit: number, restart: boolean, diagonal = d.diagonal): Drawing => ({ line: restart ? [key] : d.line.concat(key), limit, diagonal });
  const lone = (weak: Count, strong: Count) => weak.pieces === 1 && weak.kings === 1 && strong.kings >= 1;

  if (after.variant.full === 'dameo') { // PlayStrategy: 25 king moves each without a capture; king against king 2 moves each
    if (w.pieces === 1 && b.pieces === 1 && w.kings + b.kings === 2) return next(4, capture || promotes);
    return next(50, capture || !byKing);
  }
  if (after.variant.full === 'turkish') { // TUDAF: one piece each. The federation leaves games without progress to the referee: 50 moves each is our choice
    const forward = !byKing && after.geo.row[m.from] !== after.geo.row[m.to]; // sideways moves of men can be taken back
    return next(turkishDrawn(after) ? 0 : 100, capture || forward);
  }
  if (after.variant.shared) return next(Infinity, capture); // the board says itself when it is over, see artamonov.ts
  if (after.variant.full === 'altai') // the user's ruleset: two biys, or 52 half-moves without a capture
    return next(all === 2 && after.board.filter(c => c.length > 1).length === 2 ? 0 : 52, capture);
  if (after.variant.frisian) {
    if (all > 3 || w.kings + b.kings !== all) return next(Infinity, true);
    return next(all === 3 ? 14 : 4, capture || promotes);
  }
  if (after.variant.frisianSide) return next(50, capture || !byKing); // Frisian against International: 25 king moves each, our choice
  if (after.variant.key === 'standard') {
    const strong = lone(w, b) ? b : lone(b, w) ? w : null, limit = !strong || all > 4 ? 50 : strong.pieces <= 2 ? 10 : 32;
    if (limit === 50) return next(50, capture || !byKing);
    return next(limit, first || (capture && was > (limit === 10 ? 3 : 4)));
  }
  // Brazilian and Russian
  const weak: Color | null = lone(w, b) ? 'w' : lone(b, w) ? 'b' : null;
  if (weak) {
    const strong = weak === 'w' ? b : w;
    if (strong.pieces <= 2) return next(10, first || (capture && was > 3));
    if (strong.pieces === 3 && onLong(after, weak) === 1 && onLong(after) === 1) {
      const diagonal = { ...d.diagonal, [weak]: d.diagonal[weak] + 1 };
      return diagonal[weak] >= 10 ? next(10, first, diagonal) : next(30, capture, diagonal);
    }
    if (strong.kings === strong.pieces) return next(30, capture || promotes);
  }
  if (!w.kings || !b.kings) return next(Infinity, true);
  if (all === 6 || all === 7) return next(120, capture || promotes);
  if (all === 4 || all === 5) return next(60, capture || promotes);
  return next(30, capture || !byKing);
}

export class PlayGame {
  setup: Setup;
  start: Position;
  positions: Position[];      // positions[0] is the start
  moves: Move[] = [];
  times: Times[];             // clocks after each half-move; times[0] = the start
  status: Status = 'started';
  winner?: Color;
  chapter?: string;           // the study chapter this game was added as
  private drawing: Drawing[];

  constructor(setup: Setup) {
    this.setup = setup;
    const v = VARIANTS[setup.variant];
    this.start = setup.fen ? Position.fromFen(v, setup.fen) : Position.initial(v);
    this.positions = [this.start];
    const ms = setup.clock ? (setup.clock.initial || setup.clock.increment) * 1000 : 0;
    this.times = [{ w: ms, b: ms }];
    this.drawing = [{ line: [keyOf(this.start)], limit: Infinity, diagonal: { w: 0, b: 0 } }];
  }
  get pos() { return this.positions[this.positions.length - 1]; }
  get plies() { return this.moves.length; }
  get turn(): Color { return this.pos.turn; }
  get left(): Times { return this.times[this.times.length - 1]; }
  get playing() { return this.status === 'started'; }
  /** The clocks start once both sides have moved, as in lidraughts. */
  get clockRuns() { return !!this.setup.clock && this.playing && this.plies >= 2; }
  private get repeated() { const l = this.drawing[this.drawing.length - 1].line; return l.filter(k => k === l[l.length - 1]).length >= 3; }
  get threefold() {
    return this.playing && !this.pos.variant.frisian && this.pos.variant.key !== 'altai' && this.repeated;
  }

  /** Play a move that took `ms`. Returns false when the time ran out first. */
  play(m: Move, ms: number): boolean {
    const t = { ...this.left }, c = this.turn;
    if (this.clockRuns) {
      if (ms >= t[c]) { this.flag(); return false; }
      t[c] = t[c] - ms + this.setup.clock!.increment * 1000;
    }
    this.push(m, t);
    const shared = this.pos.variant.shared, ends = shared || this.pos.variant.full === 'turkish';
    if (!this.pos.legalMoves().length) { const w = this.pos.winner(); this.end(w ? 'mate' : 'draw', w); }
    // Turkish draughts: the same position for the third time is a draw without a claim. Artamonov's checkers has no rule for that; so that a
    // game cannot go on for ever, whoever has taken more wins then as well (our choice)
    else if (ends && this.repeated) { const w = shared ? this.pos.winner() : undefined; this.end(w ? 'mate' : 'draw', w); }
    else { const d = this.drawing[this.drawing.length - 1]; if (d.line.length - 1 >= d.limit) this.end('draw'); }
    return true;
  }
  private push(m: Move, t: Times) {
    const before = this.pos, after = before.play(m);
    this.drawing.push(drawingAfter(before, m, after, this.drawing[this.drawing.length - 1]));
    this.positions.push(after); this.moves.push(m); this.times.push(t);
  }
  end(status: Status, winner?: Color) { if (this.playing) { this.status = status; this.winner = winner; } }
  /** The side to move has no time left. */
  flag() { this.left[this.turn] = 0; this.end('outoftime', other(this.turn)); }
  resign(c: Color) { this.end('resign', other(c)); }
  /** Back to the user's previous turn. */
  takeback(): boolean {
    const n = this.turn === this.setup.color ? 2 : 1;
    if (!this.playing || this.plies < n || this.plies < 2) return false;
    for (const l of [this.positions, this.moves, this.times, this.drawing] as any[][]) l.length -= n;
    return true;
  }

  keep(): Kept { return { setup: this.setup, moves: this.moves.map((m, i) => uciOf(this.positions[i], m)), times: this.times, status: this.status, winner: this.winner, chapter: this.chapter }; }
  static restore(k: Kept): PlayGame {
    const g = new PlayGame(k.setup);
    k.moves.forEach((u, i) => {
      const m = g.pos.legalMoves().find(x => uciOf(g.pos, x) === u);
      if (!m) throw new Error('unreadable move ' + u);
      g.push(m, { ...k.times[i + 1] });
    });
    g.times[0] = { ...k.times[0] }; g.status = k.status; g.winner = k.winner; g.chapter = k.chapter;
    return g;
  }
}

// ---- time ----
/** Seconds the engine may calculate. It must never lose on time because of its own calculating. */
export function searchLimit(g: PlayGame): number {
  const c = g.setup.clock;
  if (!c) return 30;
  const left = g.left[g.turn] / 1000;
  return Math.max(0.02, Math.min(left / 25 + c.increment * 0.7, left * 0.3, left - 0.4));
}

const USUAL = { none: 0, short: 1.5, normal: 4, long: 10 }, SHARE = { none: 0, short: 0.3, normal: 0.7, long: 1.1 }, MOST = { none: 0, short: 3, normal: 10, long: 30 };
/**
 * Milliseconds until the engine's move appears, counted from the start of its turn. Like a person it is quick in the opening and with forced
 * moves, slower when there is much to choose from, and faster when its clock runs low. `random` gives numbers from 0 to 1.
 */
export function thinkingTime(g: PlayGame, random: () => number = Math.random): number {
  const { think, clock } = g.setup;
  if (think === 'none') return 0;
  const left = g.left[g.turn] / 1000, seen = new Set(g.pos.legalMoves().map(m => m.from + '-' + m.to)), n = seen.size;
  let s = clock ? Math.min((left / 40 + clock.increment * 0.7) * SHARE[think], MOST[think]) : USUAL[think];
  if (n === 1) s *= 0.2;
  else {
    s *= 0.6 + Math.min(n, 20) / 25;
    if (g.pos.legalMoves()[0].captured.length) s *= 0.6;
    if (g.plies < 8) s *= 0.4;
  }
  s *= 0.5 + 1.4 * random() * random() + 0.4 * random();
  if (clock) s = Math.min(s, left * 0.2, left - 0.5);
  return Math.max(0, Math.round(s * 1000));
}
