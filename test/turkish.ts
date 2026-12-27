// Turkish draughts: move counts against the kish engine's published ones, one position for every rule of the Turkish federation, and the draws.
import { Position, VARIANTS, Move } from '../core/rules';
import { turkishDrawn } from '../core/turkish';
let bad = 0; const check = (n: string, ok: boolean, i?: any) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : JSON.stringify(i)); };
const at = (fen: string) => Position.fromFen(VARIANTS.turkish, fen);
const unique = (p: Position) => { const seen = new Map<string, Move>(); for (const m of p.legalMoves()) if (!seen.has(p.moveKey(m))) seen.set(p.moveKey(m), m); return [...seen.values()]; };
const perft = (p: Position, d: number): number => (d ? unique(p).reduce((n, m) => n + perft(p.play(m), d - 1), 0) : 1);
const list = (fen: string) => { const p = at(fen); return unique(p).map(m => p.san(m)).sort().join(' '); };

const start = Position.initial(VARIANTS.turkish);
check('16 men each on the second and third row', start.board.filter(c => c === 'w').length === 16 && start.board.filter(c => c === 'b').length === 16 && start.fen()[0] === 'W');
// github.com/Sanavesa/kish (README, 2026): 85,090 at depth 5 and 931,312 at depth 6
const table = [5, 6].map(d => perft(start, d)).join(' '); check('move counts from the start', table === '85090 931312', table);
let t = list('W:Wd4:Bh8,h7'); check('a man goes forward and sideways', t === 'd4-c4 d4-d5 d4-e4', t);
t = list('B:Wa1,a2:Bd4'); check('a black man goes down and sideways', t === 'd4-c4 d4-d3 d4-e4', t);
t = list('W:Wd4:Bd3,h8'); check('a man does not capture backwards', !t.includes('x'), t);
t = list('W:Wd4:Bc4,d6,h8'); check('a man captures sideways', t === 'd4xb4', t);
t = list('W:Wd4:Bd5,c4,b5'); check('the longest capture is compulsory', t === 'd4xb6', t);
t = list('W:Wa2,Ka8:Ba3,c8,h1'); check('man or king: equal captures are free', t === 'a2xa4 a8xd8 a8xe8 a8xf8 a8xg8 a8xh8', t);
{ // d4 takes d5, then c6 is taken and left at once
  const p = at('W:WKd1:Bd3,b5'), l = unique(p); check('a king turns to take a second piece', l.length > 0 && l.every(m => m.captured.length === 2 && m.path[0] === 28), l.map(m => m.path)); // over d3 to d5
}
{ // taking d2 opens the d file: the king comes round and passes over d2 to take what stood behind it
  const p = at('W:WKa2:Bc2,e4,c6,b5,f2'), l = unique(p).filter(m => m.captured.length > 2); check('captured pieces leave at once', l.length > 0, l.map(m => m.path.map(s => p.squareName(s))));
}
{ const p = at('W:WKd1:Bc1,f1,h8'), l = unique(p); check('a king may not turn back', l.every(m => m.captured.length === 1), l.map(m => p.san(m))); check('but it has both captures', new Set(l.map(m => m.captured[0])).size === 2, l.length); }
{ // d6 takes d7, stands on d8 and goes on sideways as a man: e8 is taken, h8 is out of its reach
  const p = at('W:Wd6:Bd7,e8,h8,a1'), l = unique(p); check('a man goes on as a man on the last row', l.length === 1 && p.san(l[0]) === 'd6xf8' && l[0].captured.length === 2 && !l[0].king, l.map(m => p.san(m))); check('and is a king then', p.play(l[0]).board[6] === 'W', p.play(l[0]).fen());
}
{ const p = at('W:Wc7:Bd8,h1'), m = p.findSan('c7-c8')!; const q = p.play(m); check('a man that steps to the last row stops there', q.turn === 'b' && q.board[3] === 'W' && q.board[4] === 'b', q.fen()); }
check('no move is a loss', at('W:Wa8:Bb8,c8,a7,a6').result() === '0-1', list('W:Wa8:Bb8,c8,a7,a6'));
check('one piece each is a draw', turkishDrawn(at('W:WKa1:Bh8')) && turkishDrawn(at('W:Wa2:Bh7')) && !turkishDrawn(at('W:WKa1,a2:Bh8')));
check('unless it can be taken', !turkishDrawn(at('W:WKa1:Ba5')));
check('names and FEN', at(start.fen()).fen() === start.fen() && /a2,/.test(start.fen()) === true, start.fen());
process.exit(bad ? 1 : 0);
