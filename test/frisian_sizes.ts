// Frisian draughts on 8x8, 12x12 and 14x14: start, numbers of moves, captures over the whole board, files.
import { Position, VARIANTS, VariantKey, geometry } from '../core/rules';
import { parsePdn, writePdn } from '../core/pdn';
import { Game } from '../core/tree';
import { PlayGame } from '../core/play';
import { hubPos } from '../core/analysis';
import { fenOf, strip, idOf, destsFor, toChar } from '../src/treejson';
import { readDests } from '../ui/draughts/src/main';
import { moveTables } from '../ui/draughtsground/src/util';
let failed = 0;
const eq = (name: string, a: any, b: any) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error('FAIL', name, JSON.stringify(a), 'expected', JSON.stringify(b)); } };
const at = (v: VariantKey, fen: string) => Position.fromFen(VARIANTS[v], fen);
const sans = (p: Position) => p.legalMoves().map(m => p.san(m)).filter((t, i, l) => l.indexOf(t) === i).sort();
function perft(p: Position, d: number): number {
  const seen = new Set<string>(); let n = 0;
  for (const m of p.legalMoves()) { const k = p.moveKey(m); if (seen.has(k)) continue; seen.add(k); n += d > 1 ? perft(p.play(m), d - 1) : 1; }
  return n;
}
// the engines' own rules give the same numbers (bin/frisian8 perft); 10x10 is known from other programs
const TABLE: [VariantKey, number, number, number[]][] = [['frisian', 50, 20, [9, 81, 658, 3874, 21265]], ['frisian8', 32, 12, [7, 49, 302, 1318, 5682]], ['frisian12', 72, 30, [11, 121, 1222, 9246]], ['frisian14', 98, 42, [13, 169, 2042, 19066]]];
for (const [v, squares, men, counts] of TABLE) {
  const p = Position.initial(VARIANTS[v]);
  eq(v + ' squares and men', [p.geo.squares, p.board.filter(c => c === 'w').length, p.board.filter(c => c === 'b').length], [squares, men, men]);
  counts.forEach((n, i) => eq(v + ' moves at depth ' + (i + 1), perft(p, i + 1), n));
  eq(v + ' Hub text', hubPos(p).length, squares + 1);
  eq(v + ' FEN', at(v, p.fen()).fen(), p.fen());
}
// a man captures in eight directions, over three rows and columns: 14x14, square 53 in row 8
eq('14x14 diagonally', sans(at('frisian14', 'W:W53:B46')), ['53x40']);
eq('14x14 up a file', sans(at('frisian14', 'W:W53:B39')), ['53x25']);
eq('14x14 down a file', sans(at('frisian14', 'W:W53:B67')), ['53x81']);
eq('14x14 along a row', sans(at('frisian14', 'W:W53:B54')), ['53x55']);
eq('12x12 a king across the board', sans(at('frisian12', 'W:WK67:B45')), ['67x12', '67x17', '67x23', '67x28', '67x34', '67x39', '67x6']);
// the rules of 10x10: value of a king, three moves of a king, draws
for (const v of ['frisian8', 'frisian12', 'frisian14'] as VariantKey[]) {
  const n = VARIANTS[v].size ** 2 / 2, half = VARIANTS[v].size / 2;
  // a king with a man, going to and fro; Black's moves stay out of its lines, or it could capture
  let p = at(v, `W:WK${n},${n - half + 1}:B2,${3 * half + 1}`);
  [[n, n - half], [n - half, n], [n, n - half]].forEach(([a, b], i) => { p = p.play(p.legalMoves().find(m => m.from === a && m.to === b)!);
    const [c, d] = [[3 * half + 1, 4 * half + 1], [4 * half + 1, 5 * half + 2], [2, half + 3]][i]; p = p.play(p.legalMoves().find(m => m.from === c && m.to === d)!); });
  eq(v + ' the king rests after three moves', [p.km.w, p.legalMoves().some(m => m.king)], [3, false]);
  const g = new PlayGame({ variant: v, fen: `W:WK${n}:BK${half + 2}`, engine: '', engineName: '', depth: 1, clock: null, think: 'none', color: 'w' });
  while (g.playing && g.plies < 20) { const q = g.pos, m = q.legalMoves().find(x => !x.captured.length && q.play(x).legalMoves().every(y => !y.captured.length)); if (!m) break; g.play(m, 0); }
  eq(v + ' king against king is drawn after two moves each', [g.plies, g.status], [4, 'draw']);
}
// a random game goes through a file, and every square through the texts of the board
for (const v of ['frisian8', 'frisian12', 'frisian14'] as VariantKey[]) for (let i = 0; i < 12; i++) {
  const g = new Game(VARIANTS[v]); let p: number[] = [];
  for (let k = 0; k < 250; k++) {
    const pos = g.position(p), ms = pos.legalMoves(); if (!ms.length) break;
    const back = readDests(destsFor(pos).dests)!, want: Record<string, string[]> = pos.dests();
    eq(v + ' destinations', Object.keys(back).filter(k => k !== 'undefined').sort().map(k => [k, back[k]]), Object.keys(want).sort().map(k => [k, want[k]]));
    const ids = new Map<string, string>();
    for (const m of ms) { const id = idOf(pos, m), key = pos.moveKey(m); if (ids.has(id) && ids.get(id) !== key) eq(v + ' one id for two moves', pos.fen(), ''); ids.set(id, key); }
    eq(v + ' position text', at(v, strip(fenOf(pos))).fen(), pos.fen());
    p = g.addMove(p, ms[Math.floor(Math.random() * ms.length)]);
  }
  const problems: string[] = [], text = writePdn(g), b = parsePdn(text, problems);
  eq('round trip ' + v, [b.variant.key, b.nodeAt(b.mainline()).fen, problems], [v, g.nodeAt(p).fen, []]);
  eq('by the game type alone ' + v, parsePdn(text.replace(/\[Variant [^\n]*\n/, '')).variant.key, v);
}
eq('letters of the squares', [Object.keys(toChar).length, new Set(Object.values(toChar)).size], [98, 98]);
const by = (h: string, moves = '') => parsePdn(h + '\n\n' + moves + ' *').variant.key;
eq('Frisian without a size', [by('[GameType "40"]', '1. 32-28 19-23'), by('[Variant "Frisian"]', '1. 32-28'), by('[GameType "40"]', '1. 43-37 {98 of 100} 25-31 1/2-1/2'), by('[GameType "40"]', '1. 58-52 41-46'), by('[GameType "40,W,10,10,N2,0"]', '1. 32-28')], ['frisian', 'frisian', 'frisian', 'frisian12', 'frisian']);
eq('names', [by('[Variant "Frisian 8x8"]', '1. 21-17'), by('[Variant "Frisian 14 x 14"]')], ['frisian8', 'frisian14']);
eq('10x10 is written as before', /\[GameType "40"\]/.test(writePdn(new Game(VARIANTS.frisian))), true);
// the tables for clicks made in advance
for (const n of [8, 10, 12, 14]) {
  const t = moveTables(n), g = geometry({ size: n }), none = (l: number[]) => l.map(x => x || -1), all = g.nb.slice(1);
  eq('neighbours ' + n, [t.up, t.down, t.horizontal].map(l => l.slice(1, g.squares + 1)), [all.map(l => none([l[0], l[1], l[6]])), all.map(l => none([l[2], l[3], l[7]])), all.map(l => none([l[4], l[5]]))]);
}
console.log(failed ? failed + ' failed' : 'Frisian on other boards ok');
process.exit(failed ? 1 : 0);
