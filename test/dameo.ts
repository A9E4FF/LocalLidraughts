// Dameo: positions and expected results from PlayStrategy's own tests (strategygames, DameoVariantTest.scala and DameoFenTest.scala, MIT).
import { Position, VARIANTS } from '../core/rules';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
const at = (fen: string) => Position.fromFen(VARIANTS.dameo, fen);
/** Moves by starting square: how many first steps each piece has, as PlayStrategy counts them. */
function counts(p: Position): string {
  const by: Record<string, Set<number>> = {};
  for (const m of p.legalMoves()) (by[p.squareName(m.from)] = by[p.squareName(m.from)] || new Set()).add(m.path[0]);
  return Object.keys(by).sort().map(k => k + ':' + by[k].size).join(' ');
}
const other = (fen: string) => (fen[0] === 'W' ? 'B' : 'W') + fen.slice(1);
const start = Position.initial(VARIANTS.dameo);
assert(start.board.filter(c => c === 'w').length === 18 && start.board.filter(c => c === 'b').length === 18, '18 men each');
assert(start.legalMoves().length === 52, '52 opening moves, not ' + start.legalMoves().length);
assert(at(other(start.fen())).legalMoves().length === 52, '52 opening moves for Black');
assert(/a1:2 .*b2:3 .*e3:3/.test(counts(start)), 'moves by square ' + counts(start));
const cases: [string, string, string][] = [
  ['W:WKc2,d4:BKf7,g5', 'c2:23 d4:3', 'f7:23 g5:3'],
  ['W:Wd4,e1,f1,g1:Bd5,e8,f8,g8', 'd4:1', 'd5:1'],
  ['W:Wc5,d2,d4,e1,f1,g1:Bc4,d5,d7,e8,f8,g8', 'd4:1', 'd5:1'],
  ['W:Wb6,c5,d2,d4,e1,f1,g1:Bb3,c4,d5,d7,e8,f8,g8', 'c5:1 d4:2', 'c4:1 d5:2'],
  ['W:Wb6,c5,d2,Kd4,e1,f1,g1:Bb3,c4,Kd5,d7,e8,f8,g8', 'c5:1 d4:2', 'c4:1 d5:2'],
];
for (const [fen, w, b] of cases) { assert(counts(at(fen)) === w, fen + ' White ' + counts(at(fen))); assert(counts(at(other(fen))) === b, fen + ' Black ' + counts(at(other(fen)))); }
const chain = at('W:Wc1,e1,g1:Bc2,c4,c6,e2,e4,e6,g2,g4,g6'), m = chain.findSan('c1xc7')!;
assert(chain.legalMoves().length === 3 && chain.play(m).fen() === at('B:Wc7,e1,g1:Be2,e4,e6,g2,g4,g6').fen(), 'the whole capture');
assert(!at('W:Wc4,e4,g4:Bc5').play(at('W:Wc4,e4,g4:Bc5').findSan('c4xc6')!).legalMoves().length, 'White wins by taking the last man');
const block = at('W:Wa1,a3,a4,b1,c5:Ba2'); assert(!block.play(block.findSan('c5-c6')!).legalMoves().length, 'White wins by blocking');
// our own positions: a man on the last row in the middle of a capture stays a man, and pieces that were taken still block
const mid = at('W:Wd6:Bd7,e8,f7'), over = mid.legalMoves();
assert(over.length === 1 && mid.san(over[0]) === 'd6xf6' && over[0].captured.length === 3 && !mid.crowns(over[0]), 'no crown in passing ' + over.map(x => mid.san(x)));
assert(at('W:Wa1,b2,c3:Bh8').legalMoves().some(x => at('W:Wa1:Bh8').squareName(x.to) === 'd4' && x.from === 57), 'a line of men moves by its last man');
assert(!at('W:Wa1,Kb2,c3:Bh8').legalMoves().some(x => x.from === 57 && x.to === 28), 'but not over a king');
console.log('dameo ok');
