// Russian draughts: move counts against published tables, the rules that differ from Brazilian draughts, and the bridge to the shashki engine.
//   SHASHKI=path to the engine (optional): move counts of random positions with many kings, and searches through the bridge
import { Position, VARIANTS, Move } from '../core/rules';
import { hubPos, hubMove, moveFromHub } from '../core/analysis';
import { idOf } from '../src/treejson';
import { Game } from '../core/tree';
import bridge from '../app/ucibridge.js';
import { execFileSync } from 'child_process';
let bad = 0; const check = (n: string, ok: boolean, i?: any) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : JSON.stringify(i)); };
const V = VARIANTS.russian, at = (fen: string) => Position.fromFen(V, fen);
const unique = (p: Position) => { const seen = new Map<string, Move>(); for (const m of p.legalMoves()) if (!seen.has(p.moveKey(m))) seen.set(p.moveKey(m), m); return [...seen.values()]; };
const perft = (p: Position, d: number): number => (d ? unique(p).reduce((n, m) => n + perft(p.play(m), d - 1), 0) : 1);

const table = [1, 2, 3, 4, 5, 6].map(d => perft(Position.initial(V), d)).join(' ');
check('move counts from the start', table === '7 49 302 1469 7482 37986', table);
{ const l = unique(at('W:Wc3,h4:Bd4,d6,g5')).map(m => m.captured.length).sort().join(); check('a shorter capture may be chosen', l === '1,2', l); }
{ // f6 takes e7 and becomes a king on d8, which goes on over b6
  const p = at('W:Wf6:Be7,b6'), l = unique(p); check('a man becomes a king in the middle of a capture', l.length === 1 && l[0].captured.length === 2 && p.play(l[0]).board[l[0].to] === 'W' && !l[0].king, l);
  const b = Position.fromFen(VARIANTS.brazilian, p.fen()).legalMoves(); check('but not in Brazilian draughts', b.length === 1 && b[0].captured.length === 1, b);
}
{ // the king takes b2 from a1 and must stop where it can take another piece
  const l = unique(at('W:WKa1:Bb2,d6')); check('a king stops where it can go on', l.length > 0 && l.every(m => m.captured.length === 2), l.map(m => m.path));
}
// two captures between the same squares get two ids, and both stay in the tree
let twins = 0, seed = 5; const rnd = (n: number) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
const random = (kings: number) => { for (;;) { const p = new Position(V, undefined, rnd(2) ? 'w' : 'b'); for (let i = 0; i < 3 + rnd(12); i++) { const s = 1 + rnd(32), w = rnd(2) === 1, k = rnd(100) < kings || (w ? s <= 4 : s > 28); p.board[s] = w ? (k ? 'W' : 'w') : k ? 'B' : 'b'; } if (p.board.includes('w') || p.board.includes('W')) if (p.legalMoves().length) return p; } };
const raid = () => { for (;;) { const p = new Position(V); for (let i = rnd(2); i >= 0; i--) p.board[1 + rnd(32)] = 'W'; for (let i = 5 + rnd(5); i; i--) p.board[1 + rnd(28)] = 'b'; if (p.board.includes('W') && p.legalMoves()[0]?.captured.length) return p; } }; // kings among many men
const sample = Array.from({ length: 4500 }, (_, i) => (i % 3 ? random(i % 3 === 1 ? 50 : 10) : raid()));
for (const p of sample) {
  const l = unique(p), ids = l.map(m => idOf(p, m)); if (new Set(ids).size !== l.length) check('ids', false, p.fen());
  const g = new Game(V, p.fen()); l.forEach(m => g.addMove([], m)); if (g.root.children.length !== l.length) check('tree', false, p.fen());
  if (new Set(l.map(m => m.from + '-' + m.to)).size < l.length) twins++;
}
check('different captures between the same squares are kept apart', twins > 20, twins);
// the bridge names every move so that it comes back the same, and arrives at the same position
let wrong = 0; for (const p of sample) for (const m of unique(p)) {
  const b = new bridge.Board(hubPos(p), true), t = b.fromHub(hubMove(m)), c = new bridge.Board(hubPos(p), true), back = c.toHub(t.replace(/x/g, ':'));
  const q = p.play(moveFromHub(p, hubMove(m))!), same = (x: string) => x.split('x').slice(0, 2).join() + '|' + x.split('x').slice(2).sort().join();
  if (hubPos(q) !== b.turn + b.sq.map((x: string) => x || 'e').join('') || same(back) !== same(hubMove(m)) || c.sq.join() !== b.sq.join()) { if (!wrong++) console.log(p.fen(), hubMove(m), t, back); }
}
check('bridge: moves there and back', !wrong, wrong);
check('bridge: forced wins and scores', bridge.score('win', 5, 100) === 99.95 && bridge.score('win', -2, 100) === -99.98 && bridge.score('cp', 107, 100) === 1.07);
check('bridge: positions are given in a1-h8', new bridge.Board(hubPos(at('B:WKa1,c3:Bh8,Kb8')), true).fen() === 'B:Wc3,Ka1:BKb8,h8', new bridge.Board(hubPos(at('B:WKa1,c3:Bh8,Kb8')), true).fen());
if (process.env.SHASHKI) {
  const ok = sample.filter(p => !(new bridge.Board(hubPos(p), true)).problem()), input = ok.map(p => 'position fen ' + p.fen().replace(/\d+/g, s => 'abcdefgh'[p.geo.col[+s]] + (8 - p.geo.row[+s])) + '\nperft 3\n').join('');
  const out = execFileSync(process.env.SHASHKI, { input }).toString().trim().split(/\r?\n/); let off = 0;
  ok.forEach((p, i) => { const n = perft(p, 3); if (String(n) !== out[i]) { if (!off++) console.log(p.fen(), n, out[i]); } });
  check(`move counts of ${ok.length} positions agree with the engine`, !off && out.length === ok.length, [off, out.length]);
}
process.exit(bad ? 1 : 0);
