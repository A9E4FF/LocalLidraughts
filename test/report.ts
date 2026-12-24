import { accuracy, explain, findMove, outcome, squaresOf } from '../core/report';
import { parsePdn } from '../core/pdn';
import { Position, VARIANTS } from '../core/rules';
let failed = 0;
const eq = (name: string, a: any, b: any) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error('FAIL', name, JSON.stringify(a), 'expected', JSON.stringify(b)); } };
eq('squares', [squaresOf('3228'), squaresOf('32-28'), squaresOf('28x19x10')], [[32, 28], [32, 28], [28, 19, 10]]);
eq('no moves', accuracy([]), undefined); eq('perfect', Math.round(accuracy([0, 0, 0])!), 100);
eq('one disaster counts', accuracy([0, 0, 0, 60])! < 60, true);
// a plain shot: Black gives a man for nothing
const S = VARIANTS.standard, p = Position.fromFen(S, 'B:W33,38,43:B19,13,8'), m = p.findSan('19-23')!, q = p.play(m);
eq('exchange counted to the quiet position', outcome(Position.fromFen(S, 'W:W28,33:B23,18'), ['28x19'], 'w').material, 1);
const e = explain({ before: Position.fromFen(S, 'B:W32,38:B17,8'), after: Position.fromFen(S, 'B:W32,38:B17,8').play(Position.fromFen(S, 'B:W32,38:B17,8').findSan('17-21')!), san: '17-21', cls: 'inaccuracy', loss: 12, chance: 40, best: ['8-12'], reply: ['32-27', '21x32', '38x27'] });
eq('even exchange is not called a loss', e, { title: '17-21 is an inaccuracy', text: 'It costs 12% of the winning chances. Better was 8-12.' });
const b = Position.fromFen(S, 'B:W28,38:B17,8'), l = explain({ before: b, after: b.play(b.findSan('17-22')!), san: '17-22', cls: 'blunder', loss: 40, chance: 10, best: ['8-13'], reply: ['28x17'] });
eq('lost piece', l, { title: '17-22 is a blunder', text: 'After 28x17, White is a piece up. Better was 8-13.' });
eq('material is not claimed against the evaluation', explain({ before: b, after: b.play(b.findSan('17-22')!), san: '17-22', cls: 'inaccuracy', loss: 12, chance: 48, best: ['8-13'], reply: ['28x17'] }).text, 'It costs 12% of the winning chances. Better was 8-13.');
eq('unknown engine move', findMove(q, '50-1'), undefined);
// a1..h8 notation
const read = (s: string) => { const problems: string[] = [], g = parsePdn(s, problems); return { v: g.variant.key, sans: g.nodesAlong(g.mainline()).slice(1).map(n => n.san), problems }; };
eq('algebraic', read('[GameType "26"]\n\n1. c3-d4 f6-g5 2. b2-c3?! g7-f6 *'), { v: 'brazilian', sans: ['22-18', '11-16', '25-22', '8-11'], problems: [] });
eq('algebraic without headers', read('1. c3-b4 b6-a5 2. b4-c5 d6xb4 3. a3xc5 *').v, 'brazilian');
eq('algebraic capture', read('1. c3-b4 b6-a5 2. b4-c5 d6xb4 3. a3xc5 *').sans.length, 5);
eq('algebraic illegal', read('[GameType "26"]\n\n1. c3-d4 f6-c5 *').problems, ['The game was read up to move 1... f6-c5, which is not a legal move there.']);
eq('unreadable text', read('hello there').problems.length, 1);
if (failed) process.exit(1); console.log('report ok');
