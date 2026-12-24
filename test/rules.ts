import { Position, VARIANTS } from '../core/rules';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
const std = Position.initial(VARIANTS.standard), br = Position.initial(VARIANTS.brazilian);
assert(std.legalMoves().length === 9, 'standard opening 9 moves ' + std.legalMoves().length);
assert(br.legalMoves().length === 7, 'brazilian opening 7 moves ' + br.legalMoves().length);
// perft-ish known value for international draughts: depth1=9, depth2=81 (no captures), depth 3=...
function perft(p: Position, d: number): number { if (!d) return 1; let n = 0; for (const m of p.legalMoves()) n += perft(p.play(m), d - 1); return n; }
console.log('std perft', [1,2,3,4,5].map(d => perft(std, d)).join(' '));
console.log('br perft', [1,2,3,4,5].map(d => perft(br, d)).join(' '));
// multi capture + majority
const p = Position.fromFen(VARIANTS.standard, 'W:W46,K50:B41,32,23,19,29');
console.log(p.legalMoves().map(m => p.san(m)));
console.log(Position.fromFen(VARIANTS.standard, 'W:W31,32:B1').fen(), std.fen());
assert(Position.fromFen(VARIANTS.standard, 'W:W31-50:B1-20').fen() === std.fen(), 'ranges in a FEN');
assert(Position.fromFen(VARIANTS.standard, 'B:W30,35-37,K48-49:B1').fen() === Position.fromFen(VARIANTS.standard, 'B:W30,35,36,37,K48,K49:B1').fen(), 'ranges between single squares, kings');

// ---- Frisian ----
const fr = Position.initial(VARIANTS.frisian);
// reference values (9, 81, 658, 3874, 21265) come from an independent Frisian implementation (Scan difftest);
// moves with the same captured set count once, like in Hub notation
function perftUnique(p: Position, d: number): number { if (!d) return 1; const seen = new Set<string>(); let n = 0;
  for (const m of p.legalMoves()) { const k = m.from + '>' + m.to + ':' + m.captured.slice().sort((a, b) => a - b).join(','); if (seen.has(k)) continue; seen.add(k); n += perftUnique(p.play(m), d - 1); } return n; }
assert([1,2,3,4,5].map(d => perftUnique(fr, d)).join(' ') === '9 81 658 3874 21265', 'frisian perft');
const orth = Position.fromFen(VARIANTS.frisian, 'W:W28:B18');
assert(orth.legalMoves().map(m => orth.san(m)).join() === '28x8', 'frisian orthogonal capture ' + orth.legalMoves().map(m => orth.san(m)));
const orthStd = Position.fromFen(VARIANTS.standard, 'W:W28:B18');
assert(orthStd.legalMoves().every(m => !m.captured.length), 'no orthogonal capture in international');
// value rule: 1 king (199) < 2 men (200)
const val = Position.fromFen(VARIANTS.frisian, 'W:W28,KW1:B23,K22,18,8'.replace('KW1','K46'));
console.log('value rule', val.legalMoves().map(m => val.san(m) + ':' + m.captured.join('/')));
// three king moves rule: a king may only move 3 times in a row while men remain
let kp = Position.fromFen(VARIANTS.frisian, 'W:WK46,50:B3,5');
const quiet = (p: Position) => p.legalMoves().find(m => !m.captured.length && !p.play(m).legalMoves().some(x => x.captured.length));
const kingMoves = [[46, 41], [41, 46], [46, 41]];
for (const [a, b] of kingMoves) {
  const m = kp.legalMoves().find(x => x.from === a && x.to === b); assert(!!m, `move ${a}-${b} legal`); kp = kp.play(m!);
  const bm = quiet(kp); assert(!!bm, 'black quiet move'); kp = kp.play(bm!);
}
assert(kp.km.w === 3, 'three king moves counted ' + kp.km.w);
assert(!kp.legalMoves().some(m => m.from === 41), 'fourth consecutive king move blocked');
assert(kp.legalMoves().some(m => m.from === 50), 'man can still move');
assert(Position.fromFen(VARIANTS.frisian, kp.fen()).km.w === 3, 'km survives fen round trip');
console.log('frisian ok');
