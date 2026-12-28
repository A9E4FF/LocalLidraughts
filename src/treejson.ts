import { getLook } from './look';
import { Position, Move, hasKingRule } from '../core/rules';
import piotr from '../ui/draughts/src/piotr';
import { Node as GNode } from '../core/tree';

export const toChar: Record<string, string> = {};
Object.keys(piotr).forEach(c => { toChar[(piotr as any)[c]] = c; });
export const k2 = (n: number) => (n < 10 ? '0' + n : '' + n);
// lidraughts FEN: our FEN without the king-move part, then :H0:F1 and, for Frisian, :+<black count><square>+<white count><square>
export const fenOf = (p: Position) => {
  const base = p.fen().replace(/:K[\d,]+/, '');
  if (!hasKingRule(p.variant)) return base + ':H0:F1';
  const k = p.km, pad = (n: number) => (n ? (n < 10 ? '0' + n : '' + n) : '');
  return base + ':H0:F1:+' + k.b + pad(k.bp) + '+' + k.w + pad(k.wp);
};
export const strip = (fen: string) => {
  let km = '';
  const m = fen.match(/:\+(\d)(\d*)\+(\d)(\d*)$/);
  if (m) { const b = +m[1], bp = +(m[2] || 0), w = +m[3], wp = +(m[4] || 0); if (b || w) km = `:K${w},${b},${wp},${bp}`; }
  return fen.replace(/:\+\d\d*\+\d\d*$/, '').replace(/:H\d+/, '').replace(/:F\d+/, '') + km;
};

export const META: Record<string, { name: string; short: string; gameType: string; board: string; dims: [number, number, string?] }> = {
  standard: { name: 'Standard', short: 'STD', gameType: '20', board: '100', dims: [10, 10] },
  brazilian: { name: 'Brazilian', short: 'BRA', gameType: '26', board: '64', dims: [8, 8] },
  frisian: { name: 'Frisian', short: 'FRI', gameType: '40', board: '100', dims: [10, 10] },
  frisian8: { name: 'Frisian 8x8', short: 'FR8', gameType: '40,W,8,8,N2,0', board: '64', dims: [8, 8] },
  frisian12: { name: 'Frisian 12x12', short: 'F12', gameType: '40,W,12,12,N2,0', board: '144', dims: [12, 12] },
  frisian14: { name: 'Frisian 14x14', short: 'F14', gameType: '40,W,14,14,N2,0', board: '196', dims: [14, 14] },
  russian: { name: 'Russian', short: 'RUS', gameType: '25', board: '64', dims: [8, 8] },
  dameo: { name: 'Dameo', short: 'DAM', gameType: '', board: '64', dims: [8, 8, 'dameo'] },
  turkish: { name: 'Turkish', short: 'TUR', gameType: '30', board: '64', dims: [8, 8, 'turkish'] },
  artamonov: { name: 'Artamonov', short: 'ART', gameType: '', board: '64', dims: [8, 8] },
  versusw: { name: 'Frisian vs International', short: 'FvI', gameType: '', board: '100', dims: [10, 10] },
  versusb: { name: 'International vs Frisian', short: 'IvF', gameType: '', board: '100', dims: [10, 10] },
  altai: { name: 'Altai', short: 'ALT', gameType: '', board: 'altai', dims: [7, 14, 'altai'] },
};
/** 1 = squares are shown as a1 to h8: always in Dameo and Turkish draughts, on 32 squares when it is chosen under Appearance. */
export const coordSystem = (key: string, notation: string) => (key === 'dameo' || key === 'turkish' || (notation === 'alg' && META[key].board === '64') ? 1 : 0);
export const GLYPHS: Record<number, [string, string]> = { 1: ['!', 'Good move'], 2: ['?', 'Mistake'], 3: ['!!', 'Brilliant move'], 4: ['??', 'Blunder'], 5: ['!?', 'Interesting move'], 6: ['?!', 'Dubious move'] };

// ---- stand-in for the lidraughts server ----
export function destsFor(p: Position) {
  const moves = p.legalMoves(), by: Record<string, string[]> = {}, ucis: string[] = [];
  let capt = 0;
  for (const m of moves) {
    const o = k2(m.from), d = k2(m.to);
    (by[o] = by[o] || []).indexOf(d) < 0 && by[o].push(d);
    if (m.captured.length) { capt = Math.max(capt, m.captured.length); ucis.push(o + m.path.map(k2).join('')); }
  }
  const str = Object.keys(by).map(o => toChar[o] + by[o].map(d => toChar[d]).join('')).join(' ');
  return { dests: (capt ? '#' + capt + ' ' : '') + str, destsUci: capt ? ucis : undefined };
}
export const uciOf = (m: Move) => k2(m.from) + m.path.map(k2).join('');
/** Moves between the same squares that lead to different positions, one for each: captures, and in Altai draughts also a move without one. */
export function captureChoices(p: Position, from: string, to: string): Move[] {
  const out: Move[] = [], seen = new Set<string>();
  for (const m of p.legalMoves()) if (k2(m.from) === from && k2(m.to) === to && !seen.has(p.moveKey(m))) { seen.add(p.moveKey(m)); out.push(m); }
  return out;
}
/** Two characters for the start and end of a move. Where these squares fit several captures, the second and later ones end with a character that no square has. */
export function idOf(p: Position, m: Move): string {
  const choices = captureChoices(p, k2(m.from), k2(m.to)), rank = choices.length > 1 ? choices.findIndex(x => p.moveKey(x) === p.moveKey(m)) : 0;
  return toChar[k2(m.from)] + (rank > 0 ? String.fromCharCode(256 + 128 * rank + m.to) : toChar[k2(m.to)]);
}

export function nodeFor(p: Position, m: Move, ply: number) {
  const child = p.play(m), d = destsFor(child);
  return { ply, fen: fenOf(child), id: idOf(p, m), uci: uciOf(m), san: p.san(m), dests: d.dests, destsUci: d.destsUci, children: [], tbhit: undefined, ...drawn(child) } as any;
}
/** A side without moves has lost, but Artamonov's checkers can end in a draw then. */
const drawn = (p: Position) => (p.variant.shared && p.result() === '1/2-1/2' ? { draw: true } : {});
// ---- Game <-> lidraughts tree ----
// The UI tells the side to move from the ply number: a game that starts with Black to move starts at ply 1.
export const startPly = (startFen: string) => (startFen[0] === 'B' ? 1 : 0);
export function toTree(n: GNode, parent: Position | null, move: Move | undefined, v: any, ply0 = 0): any {
  const pos = Position.fromFen(v, n.fen), d = destsFor(pos);
  const out: any = { ply: n.ply + ply0, fen: fenOf(pos), id: move && parent ? idOf(parent, move) : '', dests: d.dests, destsUci: d.destsUci, children: [], tbhit: undefined, ...drawn(pos) };
  if (move && parent) { out.uci = uciOf(move); out.san = parent.san(move); }
  if (n.comment) out.comments = [{ id: 'c' + n.ply, by: 'you', text: n.comment }];
  const gl = n.nags.filter(x => GLYPHS[x]).map(x => ({ id: x, symbol: GLYPHS[x][0], name: GLYPHS[x][1] }));
  if (gl.length) out.glyphs = gl;
  if (n.shapes && n.shapes.length) out.shapes = n.shapes.map(x => ({ brush: x.brush, orig: x.orig, dest: x.dest }));
  out.children = n.children.map(c => toTree(c, pos, c.move || pos.findSan(c.san), v, ply0));
  return out;
}

export function analysisData(game: import('../core/tree').Game, orientation: string, id = 'synthetic') {
  const v = game.variant, meta = META[v.key];
  const startPos = Position.fromFen(v, game.startFen);
  const root = toTree(game.root, null, undefined, v, startPly(game.startFen)), look = getLook();
  return {
    game: { id, variant: { key: v.key, name: meta.name, short: meta.short, gameType: meta.gameType, board: { key: meta.board, size: meta.dims } }, initialFen: fenOf(startPos), fen: fenOf(startPos), turns: startPly(game.startFen), player: game.startFen[0] === 'B' ? 'black' : 'white', status: { id: 20, name: 'started' }, startedAtTurn: startPly(game.startFen), source: 'local', speed: 'correspondence', perf: 'correspondence' },
    player: { color: 'white' }, opponent: { color: 'black' }, orientation, takebackable: false, moretimeable: false,
    userAnalysis: true, puzzleEditor: false, treeParts: [root], isAnon: true,
    pref: { animationDuration: 250, coords: look.coords, coordSystem: coordSystem(v.key, look.notation), highlight: true, destination: true, fullCapture: true, showKingMoves: true, resizeHandle: 2, moveEvent: 2 },
    url: { socket: '/x' },
  } as any;
}
