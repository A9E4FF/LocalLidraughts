// Artamonov's checkers: one position for every rule on checkers.fandom.com/wiki/Odnocvetnie_Shashki_(1).
import { Position, VARIANTS, Move } from '../core/rules';
import { LATE } from '../core/artamonov';
let bad = 0; const check = (n: string, ok: boolean, i?: any) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : JSON.stringify(i)); };
const name = (s: number) => { const r = Math.floor((s - 1) / 4), c = ((s - 1) % 4) * 2 + (r % 2 ? 0 : 1); return 'abcdefgh'[c] + (8 - r); };
const at = (fen: string) => Position.fromFen(VARIANTS.artamonov, fen);
const unique = (p: Position) => { const seen = new Map<string, Move>(); for (const m of p.legalMoves()) if (!seen.has(p.moveKey(m))) seen.set(p.moveKey(m), m); return [...seen.values()]; };
const text = (m: Move) => [m.from, ...m.path].map(name).join(m.captured.length ? 'x' : '-');
const list = (p: Position) => unique(p).map(text).sort().join(' ');
const go = (p: Position, t: string) => { const m = p.legalMoves().find(x => text(x) === t); if (!m) throw new Error(t + ' is not possible: ' + list(p)); return p.play(m); };

const start = Position.initial(VARIANTS.artamonov);
check('24 pieces of one colour', start.board.filter(c => c === 'w').length === 24 && start.board.filter(Boolean).length === 24);
let t = list(start); check('the first move is a capture in one\u2019s own rows', t === 'b2xd4 d2xb4 d2xf4 f2xd4 f2xh4 h2xf4', t);
let p = go(start, 'b2xd4'); check('taken pieces are counted', p.taken.w === 1 && p.taken.b === 0 && p.board.filter(Boolean).length === 23, p.taken);
t = list(p); check('Black captures downwards, White\u2019s men too', t.split(' ').every(m => m[1] > m[4]) && t.includes('c7x'), t);
p = at('W:Wc3,f6:B'); t = list(p); check('White moves every man upwards', t === 'c3-b4 c3-d4 f6-e7 f6-g7', t);
t = list(at('B:Wc3,f6:B')); check('Black moves the same men downwards', t === 'c3-b2 c3-d2 f6-e5 f6-g5', t);
p = go(p, 'c3-d4'); t = list(p); check('the piece that was just moved may not be moved back', t === 'f6-e5 f6-g5', t);
t = list(at('B:Wd4,e5:B:T0,0,18,0')); check('but it may be taken', name(18) === 'd4' && t === 'e5xc3', t);
t = list(at('B:Wd4,e5:B:T0,0,15,0')); check('and it may not capture', name(15) === 'e5' && t === 'd4-c3 d4-e3', t);
t = list(at('W:Wd4,e5,a7:B')); check('capturing is compulsory', t === 'd4xf6', t);
t = list(at('W:Wd4,c3:B')); check('men do not capture backwards', !t.includes('d4x'), t);
{ const l = unique(at('W:Wc3,d4,b4,d6,h8:B')); check('a shorter capture may be chosen, but it is played to its end', l.some(m => m.captured.length === 1) && l.some(m => m.captured.length === 2) && l.every(m => m.captured.length), l.map(text)); }
{ const q = at('W:Wf6,e7,b6:B'), l = unique(q).filter(m => name(m.from) === 'f6'); check('a man that reaches the last row goes on as a king', l.length === 1 && l[0].captured.length === 2 && q.play(l[0]).board[l[0].to] === 'W', l.map(text)); }
p = go(at('W:Wc7,h2:B'), 'c7-d8'); check('a man becomes a king on the last row', p.board[2] === 'W', p.fen());
t = list(at('W:WKa1,h8:B')); check('a king chooses where it stops: here behind nothing', !t.includes('x') && t.includes('a1-g7'), t);
t = list(at('W:WKa1,d4,h6:B')); check('a king captures from afar', ['a1xe5', 'a1xf6', 'a1xg7', 'a1xh8'].every(x => t.includes(x)), t);
{ const l = unique(at('W:WKa1,b2,d6:B')).filter(m => name(m.from) === 'a1'); check('a king has to stop where it can go on', l.length > 0 && l.every(m => m.captured.length === 2), l.map(text)); }
{ // taken pieces stay until the end of the move, so none is jumped twice
  const l = unique(at('W:WKa1,c3,e7:B')); check('taken pieces still block', l.every(m => new Set(m.captured).size === m.captured.length), l.map(text)); }
check('whoever has taken more wins when the side to move is stuck', at('W:Wb8,d8:B:T5,3,0,0').result() === '1-0' && at('W:Wb8,d8:B:T3,5,0,0').result() === '0-1' && at('B:Wa1,c1:B:T5,3,0,0').result() === '1-0');
check('as many each is a draw', at('W:Wb8,d8:B:T4,4,0,0').result() === '1/2-1/2');
{ // four kings: the game stops after 15 moves by each side
  let q = at('W:WKa1,Kh8,Kb8:B:T11,10,0,0'), n = 0; const seen: number[] = [];
  while (q.legalMoves().length && n < 100) { const l = q.legalMoves(), quiet = l.find(m => !m.captured.length); if (!quiet) break; q = q.play(quiet); n++; seen.push(q.taken.late); }
  const z = at('W:WKa1,a3:B:T11,10,0,' + LATE); check('4 pieces or less: 15 more moves each', seen.every((x, i) => x === i + 1) && z.legalMoves().length === 0 && z.result() === '1-0', [n, seen]);
  const five = at('W:WKa1,a3,h4,h2,a5:B:T10,9,0,0'); check('not with five', five.play(five.legalMoves()[0]).taken.late === 0);
}
{ const f = at('B:Wd4,Ke5:B:T2,3,18,0').fen(); check('the state is in the FEN', /:T2,3,18,0$/.test(f) && at(f).fen() === f, f); check('pieces under Black are the same', at('W:W1:B2').board.filter(c => c === 'w').length === 2); }
process.exit(bad ? 1 : 0);
