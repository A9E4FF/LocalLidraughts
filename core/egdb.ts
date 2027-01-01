// Endgame databases of Frisian draughts: our own for 8x8 (result and distance, made by engines/endgame) and Scan's
// bitbases for 10x10 (result only). A position is always looked up from the view of the side to move, as White.
import { Position, VARIANTS, Move } from './rules';

/** Where the files come from; the program reads them from disk. Names are like "frisian8/0201.feg" and "frisian/3/0201". */
export interface Files {
  size(name: string): number | null; // null: no such file
  read(name: string, from: number, length: number): Uint8Array;
  inflate(packed: Uint8Array): Uint8Array;
}
/** Result for the side to move (1 won, 0 drawn, -1 lost) and, where known, the half moves to the end of the game. */
export interface Value { r: -1 | 0 | 1; d: number | null }

export const PIECES = 5; // the databases hold positions with up to this many pieces
export const covers = (variant: string) => variant === 'frisian' || variant === 'frisian8';

const C: number[][] = [];
for (let n = 0; n <= 50; n++) C[n] = [1, 1, 2, 3, 4, 5, 6, 7].map((_, k) => (k === 0 ? 1 : n === 0 ? 0 : C[n - 1][k - 1] + C[n - 1][k]));

/** The position turned so that the side to move is White. Squares are counted from 0, in ascending order. */
export interface Turned { wm: number[]; wk: number[]; bm: number[]; bk: number[]; wolf: [number, number][] /* square and moves made, or [-1, 0] */ }
export function turned(p: Position): Turned {
  const n = p.geo.squares, flip = p.turn === 'b';
  const t: Turned = { wm: [], wk: [], bm: [], bk: [], wolf: [] };
  for (let i = 0; i < n; i++) {
    const c = p.board[flip ? n - i : i + 1];
    if (!c) continue;
    const mine = (c === 'w' || c === 'W') !== flip, king = c === 'W' || c === 'B';
    (mine ? (king ? t.wk : t.wm) : king ? t.bk : t.bm).push(i);
  }
  t.wolf = (flip ? ['b', 'w'] : ['w', 'b']).map((side, s) => {
    const count = side === 'w' ? p.km.w : p.km.b, at = side === 'w' ? p.km.wp : p.km.bp;
    const sq = flip ? n - at : at - 1, men = s ? t.bm : t.wm, kings = s ? t.bk : t.wk;
    return (count && at && men.length && kings.includes(sq) ? [sq, Math.min(count, 3)] : [-1, 0]) as [number, number];
  });
  return t;
}
const classOf = (t: Turned) => '' + t.wm.length + t.wk.length + t.bm.length + t.bk.length;
const below = (set: number[], i: number) => set.reduce((n, s) => n + (s < i ? 1 : 0), 0);
/** The number of a set of places, given in ascending order. */
const rank = (places: number[]) => places.reduce((sum, p, k) => sum + C[p][k + 1], 0);
function combine(parts: number[], radix: number[]): number { return parts.reduce((n, p, i) => n * radix[i] + p, 0); }

/** As in engines/endgame (8x8, or any size of those files). */
export function ourIndex(t: Turned, squares: number): { index: number; size: number } {
  const half = Math.round(Math.sqrt(squares / 2)), { wm, wk, bm, bk } = t;
  const men = wm.concat(bm), free = squares - men.length;
  const kingsAndMen = men.concat(wk);
  const wolf = (s: number, own: number[], kings: number[]) => (own.length && t.wolf[s][1] ? 3 * below(kings, t.wolf[s][0]) + t.wolf[s][1] : 0);
  const radix = [C[squares - half][wm.length], C[squares - half][bm.length], C[free][wk.length], C[free - wk.length][bk.length],
    wm.length ? 1 + 3 * wk.length : 1, bm.length ? 1 + 3 * bk.length : 1];
  const parts = [rank(wm.map(i => i - half)), rank(bm), rank(wk.map(i => i - below(men, i))), rank(bk.map(i => i - below(kingsAndMen, i))),
    wolf(0, wm, wk), wolf(1, bm, bk)];
  return { index: combine(parts, radix), size: radix.reduce((a, b) => a * b, 1) };
}

/** As Scan 3.1 (bb_index.cpp, GPL-3, Fabien Letouzey) numbers Frisian positions. */
export function scanIndex(t: Turned): { index: number; size: number } {
  const { wm, wk, bm, bk } = t, men = wm.concat(bm), free = 50 - men.length, kingsAndMen = men.concat(wk);
  const above = (set: number[], i: number) => set.reduce((n, s) => n + (s > i ? 1 : 0), 0);
  const radix = [C[45][wm.length], C[45][bm.length], C[free][wk.length], C[free - wk.length][bk.length],
    wm.length ? 1 + 3 * wk.length : 1, bm.length ? 1 + 3 * bk.length : 1];
  const rev = (set: number[]) => set.slice().reverse();
  const parts = [rank(rev(wm).map(i => 49 - i)), rank(bm), rank(rev(wk).map(i => 49 - i - above(men, i))), rank(bk.map(i => i - below(kingsAndMen, i))),
    wm.length && t.wolf[0][1] ? 3 * above(wk, t.wolf[0][0]) + t.wolf[0][1] : 0,
    bm.length && t.wolf[1][1] ? 3 * below(bk, t.wolf[1][0]) + t.wolf[1][1] : 0];
  return { index: combine(parts, radix), size: radix.reduce((a, b) => a * b, 1) };
}

/** Our files: "FEG1", the size of a block, the number of positions, the end of every packed block, the blocks. */
export function ourFiles(files: Files, folder: string) {
  const heads: Record<string, { block: number; count: number; ends: Uint32Array; start: number } | null> = {};
  const cache = new Map<string, Uint8Array>();
  const u32 = (b: Uint8Array, at: number) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;
  return (t: Turned, squares: number): Value | null => {
    const name = folder + '/' + classOf(t) + '.feg';
    let head = heads[name];
    if (head === undefined) {
      head = null;
      if (files.size(name) !== null) {
        const h = files.read(name, 0, 12), block = u32(h, 4), count = u32(h, 8), n = Math.ceil(count / block);
        if (String.fromCharCode(...Array.from(h.slice(0, 4))) === 'FEG1') {
          const raw = files.read(name, 12, 4 * n), ends = new Uint32Array(n);
          for (let i = 0; i < n; i++) ends[i] = u32(raw, 4 * i);
          head = { block, count, ends, start: 12 + 4 * n };
        }
      }
      heads[name] = head;
    }
    if (!head) return null;
    const { index, size } = ourIndex(t, squares);
    if (size !== head.count) return null;
    const i = Math.floor(index / head.block), key = name + ':' + i;
    let data = cache.get(key);
    if (!data) {
      const from = i ? head.ends[i - 1] : 0;
      data = files.inflate(files.read(name, head.start + from, head.ends[i] - from));
      if (cache.size > 512) cache.delete(cache.keys().next().value as string);
      cache.set(key, data);
    }
    const v = data[index % head.block];
    return v === 0 ? { r: 0, d: null } : { r: (v - 1) % 2 ? 1 : -1, d: v - 1 };
  };
}

/** Scan's files: a run of a value in every byte (bb_comp.cpp). */
export function scanFiles(files: Files, folder: string) {
  const BLOCK = 256, length = new Array(256).fill(0).map((_, b) => Math.round(Math.pow(1.2, Math.floor(b / 3))));
  const tables: Record<string, { bytes: Uint8Array; starts: number[]; count: number } | null> = {};
  return (t: Turned): Value | null => {
    // Scan's names go: men of both sides, then kings of both sides
    const name = folder + '/' + (t.wm.length + t.wk.length + t.bm.length + t.bk.length) + '/' + t.wm.length + t.bm.length + t.wk.length + t.bk.length;
    let table = tables[name];
    if (table === undefined) {
      table = null;
      const size = files.size(name);
      if (size !== null) {
        const bytes = files.read(name, 0, size), starts: number[] = [];
        let pos = 0;
        for (let i = 0; i < bytes.length; i++) { if (i % BLOCK === 0) starts.push(pos); pos += length[bytes[i]]; }
        table = { bytes, starts, count: pos };
      }
      tables[name] = table;
    }
    if (!table) return null;
    const { index, size } = scanIndex(t);
    if (size !== table.count) return null;
    let low = 0, high = table.starts.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (table.starts[mid] <= index) low = mid; else high = mid - 1; }
    let left = index - table.starts[low];
    for (let i = low * BLOCK; ; i++) {
      const b = table.bytes[i], n = length[b];
      if (left < n) return { r: ([0, -1, 1] as const)[b % 3], d: null };
      left -= n;
    }
  };
}

/** Half moves without a capture after which the game is drawn: with two or three kings and no men. */
export function drawLimit(p: Position): number {
  let kings = 0;
  for (const c of p.board) { if (c === 'w' || c === 'b') return Infinity; if (c) kings++; }
  return kings === 2 ? 4 : kings === 3 ? 14 : Infinity;
}
const pieces = (p: Position) => p.board.reduce((n, c) => n + (c ? 1 : 0), 0);

export interface Database { lookup(t: Turned, squares: number): Value | null }

/**
 * The value of a position. `quiet`: half moves since the last capture, which counts where the draw rule does.
 * Captures are not in the databases; they are played here. null: the database does not have it.
 */
export function value(db: Database, p: Position, quiet: number): Value | null {
  const moves = p.legalMoves();
  if (!moves.length) return { r: -1, d: 0 };
  const limit = drawLimit(p);
  if (quiet >= limit) return { r: 0, d: null };
  if (moves[0].captured.length) {
    const v = best(moves.map(m => after(db, p, m, quiet)));
    // with the draw rule the database counts to the next capture, which is this one
    return v && v.r && limit !== Infinity ? { r: v.r, d: v.r > 0 ? 1 : 2 } : v;
  }
  if (pieces(p) > PIECES) return null;
  const v = db.lookup(turned(p), p.geo.squares);
  if (v && v.r && v.d !== null && v.d > limit - quiet) return { r: 0, d: null };
  return v;
}
/** The value of a move for the side that makes it. */
export function after(db: Database, p: Position, m: Move, quiet: number): Value | null {
  const man = p.board[m.from] === 'w' || p.board[m.from] === 'b';
  const child = p.play(m), v = value(db, child, m.captured.length || man ? 0 : quiet + 1); // a capture or a man starts the count again
  return v && { r: -v.r as -1 | 0 | 1, d: v.r && v.d !== null ? v.d + 1 : null };
}
/** The best of the values of all moves; null if it cannot be told. */
function best(values: (Value | null)[]): Value | null {
  const known = values.filter(v => !!v) as Value[];
  const wins = known.filter(v => v.r === 1), all = known.length === values.length;
  if (wins.length) return { r: 1, d: wins.some(v => v.d === null) ? null : Math.min(...wins.map(v => v.d!)) };
  if (!all) return null;
  if (known.some(v => v.r === 0)) return { r: 0, d: null };
  return { r: -1, d: known.some(v => v.d === null) ? null : Math.max(...known.map(v => v.d!)) };
}

// ---- the answer to the analysis board, in the form of the lidraughts tablebase ----
export interface TableMove { uci: string; san: string; wdl: number | null; dtm: number | null; dtz: number | null; capture: boolean; checkmate: boolean }
export interface Table { moves: TableMove[]; value: Value | null; checkmate: boolean; note?: string }

const k2 = (n: number) => (n < 10 ? '0' + n : '' + n);
export function table(db: Database, variant: string, fen: string, quiet: number): Table {
  const p = Position.fromFen((VARIANTS as any)[variant], fen), legal = p.legalMoves(), n = pieces(p);
  if (!legal.length) return { moves: [], value: { r: -1, d: 0 }, checkmate: true };
  if (n > PIECES) return { moves: [], value: null, checkmate: false, note: 'many' };
  const seen = new Set<string>(), moves: (TableMove & { sort: number })[] = [];
  for (const m of legal) {
    if (seen.has(p.moveKey(m))) continue;
    seen.add(p.moveKey(m));
    const v = after(db, p, m, quiet), over = !p.play(m).legalMoves().length;
    moves.push({
      uci: k2(m.from) + m.path.map(k2).join(''), san: p.san(m, legal), capture: !!m.captured.length, checkmate: over,
      wdl: v ? -2 * v.r + 0 : null, dtm: v && v.d, dtz: v && !v.r ? 0 : null,
      sort: !v ? 1e6 : v.r === 1 ? (v.d ?? 500) - 1000 : v.r === -1 ? 1000 - (v.d ?? 500) : 0,
    });
  }
  const total = value(db, p, quiet);
  return {
    moves: moves.sort((a, b) => a.sort - b.sort).map(({ sort, ...m }) => m), value: total, checkmate: false,
    note: moves.every(m => m.wdl === null) ? 'missing' : undefined,
  };
}
