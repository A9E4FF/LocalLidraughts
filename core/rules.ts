// Draughts rules for International (10x10), Frisian (10x10, and the same rules on 8x8, 12x12 and 14x14), Brazilian (8x8) and Russian (8x8); Dameo, Altai draughts, Turkish
// draughts and Artamonov's checkers have their moves in dameo.ts, altai.ts, turkish.ts and artamonov.ts. Square numbering follows lidraughts: square 1 is the top-left dark square from White's side, numbers run row by row.
// Dameo and Turkish draughts use all 64 squares (1 = a8, 64 = h1), Altai draughts 62 fields.
import { dameoMoves } from './dameo';
import { altaiMoves, altaiCrown, altaiStart, AltaiState } from './altai';
import { turkishMoves } from './turkish';
import { artamonovMoves, artamonovFen, afterMove, noneTaken, pieces, readTaken, Taken } from './artamonov';

export type Color = 'w' | 'b';
export type Cell = '' | 'w' | 'W' | 'w+' | 'b' | 'B' | 'b+'; // man, king and (Altai draughts only) biy
export type VariantKey = 'standard' | 'brazilian' | 'frisian' | 'frisian8' | 'frisian12' | 'frisian14' | 'russian' | 'dameo' | 'altai' | 'turkish' | 'artamonov' | 'versusw' | 'versusb';

export interface Variant {
  key: VariantKey;
  name: string;
  size: number;
  rows: number; // starting rows per side
  frisian?: boolean; // 8 capture directions, value rule, king move limit
  frisianSide?: Color; // this side moves by the Frisian rules and the other by the international ones
  russian?: boolean; // any capture may be chosen, and a man that reaches the last row goes on capturing as a king
  full?: 'dameo' | 'altai' | 'turkish'; // a board where pieces stand on squares of both colours
  shared?: boolean; // all pieces have one colour and belong to both players; the number of pieces taken decides
}

export const VARIANTS: Record<VariantKey, Variant> = {
  standard: { key: 'standard', name: 'International (10x10)', size: 10, rows: 4 },
  brazilian: { key: 'brazilian', name: 'Brazilian (8x8)', size: 8, rows: 3 },
  frisian: { key: 'frisian', name: 'Frisian (10x10)', size: 10, rows: 4, frisian: true },
  // two empty rows between the men at the start, as on 10x10
  frisian8: { key: 'frisian8', name: 'Frisian 8x8', size: 8, rows: 3, frisian: true },
  frisian12: { key: 'frisian12', name: 'Frisian 12x12', size: 12, rows: 5, frisian: true },
  frisian14: { key: 'frisian14', name: 'Frisian 14x14', size: 14, rows: 6, frisian: true },
  russian: { key: 'russian', name: 'Russian (8x8)', size: 8, rows: 3, russian: true },
  dameo: { key: 'dameo', name: 'Dameo (8x8)', size: 8, rows: 3, full: 'dameo' },
  altai: { key: 'altai', name: 'Altai draughts (shatra)', size: 14, rows: 0, full: 'altai' },
  turkish: { key: 'turkish', name: 'Turkish (dama)', size: 8, rows: 2, full: 'turkish' },
  artamonov: { key: 'artamonov', name: 'Artamonov\u2019s checkers', size: 8, rows: 3, shared: true },
  // Frisian against International draughts, one variant for each colour of the Frisian side
  versusw: { key: 'versusw', name: 'Frisian (White) vs International', size: 10, rows: 4, frisianSide: 'w' },
  versusb: { key: 'versusb', name: 'International vs Frisian (Black)', size: 10, rows: 4, frisianSide: 'b' },
};

/** The balance of Frisian against International: the men the Frisian side starts without, as squares of Black (mirrored for White).
 *  Also `REMOVED` in engines/frisian-sizes/src/board.rs. */
export const VERSUS_REMOVED = [16, 17, 19, 20];

export interface Geometry {
  size: number;
  squares: number;
  nb: number[][]; // nb[sq][dir] with dir 0=NW 1=NE 2=SW 3=SE, 4=W 5=E 6=N 7=S, 0 when off board. 4 to 7 are two squares away (Frisian), on full boards one
  row: number[];
  col: number[];
}

const geoCache: Record<string, Geometry> = {};
/** First and last column of a row on a full board: Altai draughts has a fortress of 3x3 and a gate of one field at both ends. */
function rowSpan(full: string, r: number): [number, number] {
  if (full !== 'altai') return [0, 7];
  return r === 3 || r === 10 ? [3, 3] : r < 3 || r > 10 ? [2, 4] : [0, 6];
}
export function geometry({ size, full }: { size: number; full?: string }): Geometry {
  const id = size + (full || '');
  if (geoCache[id]) return geoCache[id];
  const row: number[] = [0], col: number[] = [0], at: Record<string, number> = {};
  for (let r = 0; r < size; r++) {
    const [a, z] = full ? rowSpan(full, r) : [r % 2 === 0 ? 1 : 0, size - 1];
    for (let c = a; c <= z; c += full ? 1 : 2) { at[r + ',' + c] = row.length; row.push(r); col.push(c); }
  }
  const squares = row.length - 1, far = full ? 1 : 2;
  const dr = [-1, -1, 1, 1, 0, 0, -far, far], dc = [-1, 1, -1, 1, -far, far, 0, 0];
  const nb: number[][] = [[0, 0, 0, 0, 0, 0, 0, 0]];
  for (let s = 1; s <= squares; s++) nb.push([0, 1, 2, 3, 4, 5, 6, 7].map(d => at[(row[s] + dr[d]) + ',' + (col[s] + dc[d])] || 0));
  return (geoCache[id] = { size, squares, nb, row, col });
}

export interface Move {
  from: number;
  to: number;
  path: number[]; // landing squares, last equals `to`
  captured: number[];
  king?: boolean; // the moving piece is a king
}

export interface KingMoves { w: number; b: number; wp: number; bp: number } // Frisian: consecutive king moves and the king's square

/** A king among many scattered pieces, above all on 12x12 and 14x14, can have millions of ways to capture. Beyond this many steps
 *  not all of them are looked at; the most valuable captures found so far are the legal ones then. Our engines do the same. */
const WAYS = 60000;
interface Ways { left: number; seen?: Set<string> }

export class Position {
  board: Cell[];
  turn: Color;
  geo: Geometry;
  km: KingMoves = { w: 0, b: 0, wp: 0, bp: 0 };
  altai: AltaiState = altaiStart();
  taken: Taken = noneTaken(); // Artamonov's checkers
  constructor(public variant: Variant, board?: Cell[], turn: Color = 'w') {
    this.geo = geometry(variant);
    this.board = board ? board.slice() : new Array(this.geo.squares + 1).fill('');
    this.turn = turn;
  }
  static initial(variant: Variant): Position {
    if (variant.full) return Position.fromFen(variant, START[variant.full]);
    const p = new Position(variant), n = p.geo.squares, per = variant.size / 2;
    for (let s = 1; s <= variant.rows * per; s++) p.board[s] = variant.shared ? 'w' : 'b';
    for (let s = n - variant.rows * per + 1; s <= n; s++) p.board[s] = 'w';
    if (variant.frisianSide) for (const s of VERSUS_REMOVED) p.board[variant.frisianSide === 'b' ? s : n + 1 - s] = '';
    return p;
  }
  clone(): Position { const p = new Position(this.variant, this.board, this.turn); p.km = Object.assign({}, this.km); p.altai = { w: { ...this.altai.w }, b: { ...this.altai.b } }; p.taken = { ...this.taken }; return p; }

  /** Whether the side to move plays by the Frisian rules. */
  get frisianTurn(): boolean { return !!this.variant.frisian || this.variant.frisianSide === this.turn; }

  private color(c: Cell): Color | '' { return c === '' ? '' : colorOf(c); }

  legalMoves(): Move[] {
    if (this.variant.full) return FULL_MOVES[this.variant.full](this);
    if (this.variant.shared) return artamonovMoves(this);
    const caps = this.captures();
    if (caps.length) return caps;
    return this.simpleMoves();
  }

  private simpleMoves(): Move[] {
    const out: Move[] = [], g = this.geo, fwd = this.turn === 'w' ? [0, 1] : [2, 3];
    for (let s = 1; s <= g.squares; s++) {
      const c = this.board[s];
      if (!c || this.color(c) !== this.turn) continue;
      if (c === 'w' || c === 'b') {
        for (const d of fwd) {
          const t = g.nb[s][d];
          if (t && !this.board[t]) out.push({ from: s, to: t, path: [t], captured: [] });
        }
      } else {
        if (this.frisianTurn) {
          const n = this.turn === 'w' ? this.km.w : this.km.b, kp = this.turn === 'w' ? this.km.wp : this.km.bp;
          if (n >= 3 && (!kp || kp === s)) continue; // a king may make at most three consecutive moves
        }
        for (let d = 0; d < 4; d++) {
          let t = g.nb[s][d];
          while (t && !this.board[t]) { out.push({ from: s, to: t, path: [t], captured: [], king: true }); t = g.nb[t][d]; }
        }
      }
    }
    return out;
  }

  private captures(): Move[] {
    const found: Move[] = [], g = this.geo, me = this.turn;
    const b = this.board;
    for (let s = 1; s <= g.squares; s++) {
      const c = b[s];
      if (!c || this.color(c) !== me) continue;
      const king = c === 'W' || c === 'B';
      const n = found.length;
      b[s] = ''; // the moving piece leaves its square
      const w: Ways = { left: WAYS };
      this.search(s, king, s, [], [], found, w);
      if (w.left < 0) { // too many ways: once more, each square with the same pieces taken only once
        found.length = n;
        this.search(s, king, s, [], [], found, { left: WAYS, seen: new Set() });
      }
      b[s] = c;
      for (let i = n; i < found.length; i++) found[i].king = king; // what it was before the move
    }
    if (this.variant.russian) return found; // no need to take as many as possible
    if (this.frisianTurn) {
      // value rule: a man is worth 100, a king 199; at equal value a king must do the capturing
      const val = (m: Move) => m.captured.reduce((t, c) => t + (b[c] === 'W' || b[c] === 'B' ? 199 : 100), 0);
      let best = 0;
      for (const m of found) best = Math.max(best, val(m));
      let top = found.filter(m => val(m) === best);
      if (top.some(m => m.king)) top = top.filter(m => m.king);
      return top;
    }
    let max = 0;
    for (const m of found) max = Math.max(max, m.captured.length);
    return found.filter(m => m.captured.length === max);
  }

  private search(origin: number, king: boolean, at: number, taken: number[], path: number[], out: Move[], ways: Ways) {
    if (ways.seen && taken.length > 3) {
      const k = at + ':' + taken.slice().sort((x, y) => x - y).join();
      if (ways.seen.has(k)) return;
      ways.seen.add(k);
    }
    if (--ways.left < 0) return;
    const g = this.geo, b = this.board, me = this.turn;
    let any = false;
    const nd = this.frisianTurn ? 8 : 4;
    for (let d = 0; d < nd; d++) {
      let s1 = g.nb[at][d];
      if (king) while (s1 && !b[s1]) s1 = g.nb[s1][d];
      if (!s1 || taken.indexOf(s1) >= 0 || !b[s1] || this.color(b[s1]) === me) continue;
      const t2 = taken.concat(s1);
      let lands: number[] = [];
      for (let l = g.nb[s1][d]; l && !b[l]; l = king ? g.nb[l][d] : 0) lands.push(l);
      if (this.variant.russian && king && lands.length > 1) { // a king has to stop where it can go on capturing, if there is such a square
        const on = lands.filter(l => this.canTake(l, t2));
        if (on.length) lands = on;
      }
      for (const land of lands) {
        any = true;
        // a man that reaches the far row mid-capture stays a man for the rest of the move, except in Russian draughts
        this.search(origin, king || (!!this.variant.russian && g.row[land] === this.lastRow), land, t2, path.concat(land), out, ways);
      }
    }
    if (!any && taken.length) out.push({ from: origin, to: at, path, captured: taken });
  }
  /** Whether a king of the side to move, standing on `at`, can take a piece that is not among `taken`. */
  private canTake(at: number, taken: number[]): boolean {
    const g = this.geo, b = this.board;
    for (let d = 0; d < 4; d++) {
      let s = g.nb[at][d];
      while (s && !b[s]) s = g.nb[s][d];
      if (s && taken.indexOf(s) < 0 && this.color(b[s]) !== this.turn && g.nb[s][d] && !b[g.nb[s][d]]) return true;
    }
    return false;
  }
  /** The row where the men of the side to move become kings. */
  private get lastRow(): number { return this.turn === 'w' ? 0 : this.geo.size - 1; }
  /** Whether the piece that makes this move ends it as a king. */
  crowns(m: Move): boolean {
    if (this.variant.full === 'altai') return !!m.king || (this.board[m.from] === this.turn && m.path.some(s => altaiCrown(this.turn, s)));
    const row = this.geo.row, last = this.lastRow;
    return !!m.king || row[m.to] === last || ((!!this.variant.russian || !!this.variant.shared) && m.path.some(s => row[s] === last));
  }
  /** Moves with the same key lead to the same position: the way of a capture may differ, but not what is taken. */
  moveKey(m: Move): string {
    return m.from + '>' + m.to + ':' + m.captured.slice().sort((a, b) => a - b).join(',') + ((this.variant.russian || this.variant.shared || this.variant.full === 'altai') && this.crowns(m) ? 'K' : '');
  }

  /** Apply a legal move and return the new position. */
  play(m: Move): Position {
    const p = this.clone(), piece = p.board[m.from];
    p.board[m.from] = '';
    for (const c of m.captured) p.board[c] = '';
    p.board[m.to] = this.crowns(m) ? piece.toUpperCase() as Cell : piece;
    p.turn = this.turn === 'w' ? 'b' : 'w';
    if (hasKingRule(this.variant)) p.updateKingMoves(this, m, piece);
    // the international side of a mixed game has no king move limit
    if (this.variant.frisianSide === 'w') { p.km.b = 0; p.km.bp = 0; }
    if (this.variant.frisianSide === 'b') { p.km.w = 0; p.km.wp = 0; }
    if (this.variant.shared) p.taken = afterMove(this.taken, this.turn, m, pieces(this));
    if (this.variant.full === 'altai') {
      const mine = p.altai[this.turn], sideways = piece === this.turn && !m.captured.length && this.geo.row[m.from] === this.geo.row[m.to] && Math.abs(m.from - m.to) === 1;
      mine.at = sideways ? m.to : 0; mine.back = sideways ? m.from : 0;
      if (piece.length > 1) mine.jump = false;
    }
    return p;
  }

  private men(c: Color): number { const man = c; let n = 0; for (let s = 1; s <= this.geo.squares; s++) if (this.board[s] === man) n++; return n; }

  /** Frisian bookkeeping for the three-king-moves rule (mirrors scaladraughts). */
  private updateKingMoves(before: Position, m: Move, piece: Cell) {
    const me = before.turn, opp: Color = me === 'w' ? 'b' : 'w', km = this.km;
    const reset = (c: Color) => { if (c === 'w') { km.w = 0; km.wp = 0; } else { km.b = 0; km.bp = 0; } };
    const tookLastMan = m.captured.some(c => before.board[c] === opp) && this.men(opp) === 0;
    const promoted = (piece === 'w' || piece === 'b') && this.board[m.to] !== piece;
    if (this.men(me) > 0) {
      const kingMove = (piece === 'W' || piece === 'B') && !m.captured.length;
      const tracked = me === 'w' ? km.wp : km.bp;
      if (kingMove && tracked && tracked !== m.from) reset(me);
      if (kingMove) { if (me === 'w') { km.w++; km.wp = m.to; } else { km.b++; km.bp = m.to; } }
      else if (tookLastMan) { km.w = km.b = km.wp = km.bp = 0; }
      else reset(me);
    } else if (tookLastMan) { if (promoted) reset(me); reset(opp); }
    else if (promoted) reset(me);
  }

  /** Standard PDN text of a move, with the full path when from/to alone is ambiguous. */
  san(m: Move, legal: Move[] = this.legalMoves()): string {
    const n = (s: number) => this.squareName(s);
    if (!m.captured.length) return n(m.from) + '-' + n(m.to);
    const same = legal.filter(x => x.captured.length && x.from === m.from && x.to === m.to).length > 1;
    return n(m.from) + 'x' + (same ? m.path.map(n).join('x') : n(m.to));
  }
  /** Squares are numbers, in Dameo and Turkish draughts a1 to h8. */
  squareName(s: number): string { return named(this.variant) ? 'abcdefgh'[this.geo.col[s]] + (8 - this.geo.row[s]) : String(s); }
  private squareOf(t: string): number {
    if (named(this.variant) && /^[a-h][1-8]$/.test(t)) return (8 - +t[1]) * 8 + t.charCodeAt(0) - 96;
    return +t;
  }

  findSan(text: string): Move | undefined {
    const nums = text.split(/[-x:]/).map(t => this.squareOf(t));
    if (nums.some(n => !n)) return;
    const legal = this.legalMoves();
    const from = nums[0], to = nums[nums.length - 1];
    let cands = legal.filter(m => m.from === from && m.to === to);
    const kind = cands.filter(m => !m.captured.length === text.includes('-')); // Altai draughts: 53-42 and 53x42 may both be possible
    if (kind.length) cands = kind;
    if (cands.length <= 1) return cands[0];
    const mid = nums.slice(1);
    // files often name only some of the squares where a capture turns
    const through = (m: Move) => { let i = 0; for (const s of m.path) if (s === mid[i]) i++; return i === mid.length; };
    return cands.find(m => m.path.join() === mid.join()) || cands.find(through) || cands[0];
  }

  fen(): string {
    const w: string[] = [], bl: string[] = [];
    for (let s = 1; s <= this.geo.squares; s++) {
      const c = this.board[s];
      if (!c) continue;
      (colorOf(c) === 'w' ? w : bl).push((c.length > 1 ? 'Y' : c === 'W' || c === 'B' ? 'K' : '') + this.squareName(s));
    }
    const k = this.km, a = this.altai;
    let extra = (k.w || k.b) ? `:K${k.w},${k.b},${k.wp},${k.bp}` : '';
    // Altai draughts: whose biy has moved, and for each side the shatra that may not go back sideways at once, with the field it came from
    if (!a.w.jump || !a.b.jump || a.w.at || a.b.at) extra = `:A${a.w.jump ? '' : 'w'}${a.b.jump ? '' : 'b'},${a.w.at},${a.w.back},${a.b.at},${a.b.back}`;
    if (this.variant.shared) extra = artamonovFen(this.taken);
    return (this.turn === 'w' ? 'W' : 'B') + ':W' + w.join(',') + ':B' + bl.join(',') + extra;
  }

  /** FEN in the form draughtsground reads ("W31,32:B1,2"). */
  groundFen(): string { return this.fen().split(':').slice(1).filter(x => x[0] === 'W' || x[0] === 'B').join(':'); }

  static fromFen(variant: Variant, fen: string): Position {
    const p = new Position(variant);
    for (const part of fen.trim().split(':')) {
      const f = part[0];
      if (f === 'K' && /^K\d+,\d+,\d+,\d+$/.test(part)) { const [a, b, c, d] = part.slice(1).split(',').map(Number); p.km = { w: a, b, wp: c, bp: d }; continue; }
      const am = part.match(/^A(w?)(b?),(\d+),(\d+),(\d+),(\d+)$/);
      if (am) { p.altai = { w: { jump: !am[1], at: +am[3], back: +am[4] }, b: { jump: !am[2], at: +am[5], back: +am[6] } }; continue; }
      const tm = variant.shared && readTaken(part);
      if (tm) { p.taken = tm; continue; }
      if (part.length === 1 && (f === 'W' || f === 'B')) { p.turn = f.toLowerCase() as Color; continue; }
      if (f !== 'W' && f !== 'B') continue;
      for (const tok of part.slice(1).split(',')) {
        if (!tok) continue;
        const king = tok[0] === 'K', biy = tok[0] === 'Y' && variant.full === 'altai', sq = king || biy ? tok.slice(1) : tok, alg = variant.size === 8 && /^[a-h][1-8]$/.test(sq);
        const n = !alg ? parseInt(sq, 10) : variant.full ? p.squareOf(sq) : (8 - +sq[1]) * 4 + ('abcdefgh'.indexOf(sq[0]) >> 1) + 1; // a1-h8 names: 8x8 only
        const range = alg ? null : sq.match(/^\d+-(\d+)$/), last = range ? +range[1] : n; // "35-38" = 35, 36, 37 and 38
        if (!n || Math.max(n, last) > p.geo.squares) continue;
        for (let s = n; s <= last; s++) p.board[s] = (variant.shared ? (king ? 'W' : 'w') : biy ? f.toLowerCase() + '+' : king ? f : f.toLowerCase()) as Cell;
      }
    }
    const t = fen.trim().split(':')[0];
    if (t === 'W' || t === 'B') p.turn = t.toLowerCase() as Color;
    return p;
  }

  /** Destinations map for draughtsground: key "31" -> ["26", ...]. */
  dests(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const m of this.legalMoves()) {
      const k = key(m.from), t = key(m.to);
      (out[k] = out[k] || []).indexOf(t) < 0 && out[k].push(t);
    }
    return out;
  }

  result(): '1-0' | '0-1' | '1/2-1/2' | undefined {
    if (this.legalMoves().length) return;
    const w = this.winner();
    return w === 'w' ? '1-0' : w === 'b' ? '0-1' : '1/2-1/2';
  }
  /** Who has won when the side to move has no move, undefined for a draw: the other side, in Artamonov's checkers whoever has taken more. */
  winner(): Color | undefined {
    if (this.variant.shared) return this.taken.w > this.taken.b ? 'w' : this.taken.w < this.taken.b ? 'b' : undefined;
    return this.turn === 'w' ? 'b' : 'w';
  }
}

/** Whether a king of at least one side may make only three moves in a row. */
export const hasKingRule = (v: Variant) => !!(v.frisian || v.frisianSide);
const FULL_MOVES = { dameo: dameoMoves, altai: altaiMoves, turkish: turkishMoves };
/** Boards of 64 squares whose names are always a1 to h8. */
export const named = (v: Variant) => v.full === 'dameo' || v.full === 'turkish';
const START = {
  dameo: 'W:Wa1,b1,c1,d1,e1,f1,g1,h1,b2,c2,d2,e2,f2,g2,c3,d3,e3,f3:Ba8,b8,c8,d8,e8,f8,g8,h8,b7,c7,d7,e7,f7,g7,c6,d6,e6,f6',
  turkish: 'W:Wa2,b2,c2,d2,e2,f2,g2,h2,a3,b3,c3,d3,e3,f3,g3,h3:Ba7,b7,c7,d7,e7,f7,g7,h7,a6,b6,c6,d6,e6,f6,g6,h6',
  altai: 'W:W39-52,Y53,54-62:B1-9,Y10,11-24',
};
export const colorOf = (c: Cell): Color => c[0].toLowerCase() as Color;
export function key(n: number): string { return n < 10 ? '0' + n : '' + n; }
