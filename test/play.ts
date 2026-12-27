import { PlayGame, Setup, thinkingTime, searchLimit, drawingAfter } from '../core/play';
import { Position, VARIANTS } from '../core/rules';
let bad = 0; const check = (n: string, ok: boolean, i?: any) => { if (!ok) { bad++; console.log('FAIL', n, JSON.stringify(i)); } else console.log('ok  ', n); };
const S = (o: Partial<Setup> = {}): Setup => ({ variant: 'standard', fen: '', engine: 'x', engineName: 'X', depth: 5, clock: null, think: 'normal', color: 'w', ...o });
const mv = (g: PlayGame, t: string, ms = 0) => { const m = g.pos.findSan(t); if (!m) throw new Error('no move ' + t); return g.play(m, ms); };

// clocks
let g = new PlayGame(S({ clock: { initial: 60, increment: 2 } }));
mv(g, '32-28', 5000); mv(g, '19-23', 5000); check('no time is taken for the first move of each side', g.left.w === 60000 && g.left.b === 60000, g.left);
mv(g, '28x19', 5000); check('then time goes down and the increment is added', g.left.w === 57000 && g.left.b === 60000, g.left);
check('takeback on the engine\'s turn: one half-move, clock too', g.takeback() && g.plies === 2 && g.left.w === 60000 && g.turn === 'w', g.left);
check('takeback on the user\'s turn: two half-moves', g.takeback() && g.plies === 0 && !g.takeback());
mv(g, '32-28'); mv(g, '19-23'); check('out of time loses', !mv(g, '28x19', 60000) && g.status === 'outoftime' && g.winner === 'b' && g.plies === 2, g.keep());
const k = PlayGame.restore(JSON.parse(JSON.stringify(g.keep()))); check('kept and restored', JSON.stringify(k.keep()) === JSON.stringify(g.keep()));
g = new PlayGame(S({ clock: { initial: 0, increment: 3 } })); check('0 minutes + 3 seconds starts with 3 seconds', g.left.w === 3000);

// ends
g = new PlayGame(S({ fen: 'W:W28:B23' })); mv(g, '28x19'); check('no pieces left loses', g.status === 'mate' && g.winner === 'w');
// king moves that give nothing away, until the game ends
const quiet = (o: Partial<Setup>) => {
  let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  for (let round = 0; round < 3000; round++) { // a dead end starts again
    const x = new PlayGame(S(o));
    while (x.playing) {
      const m = x.pos.legalMoves().filter(m => m.king && !m.captured.length && !x.pos.play(m).legalMoves().some(r => r.captured.length));
      if (!m.length) break; x.play(m[rnd(m.length)], 0);
    }
    if (!x.playing) return [x.status, x.plies].join(' ');
  }
  return 'none';
};
const drawn = (n: string, o: Partial<Setup>, plies: number) => { const r = quiet(o); check(n, r === 'draw ' + plies, r); };
drawn('25 king moves each', { fen: 'W:WK46,K47,K36:BK5,K4' }, 50);
drawn('three pieces against a king: 16 moves each', { fen: 'W:WK49,K48,K47:BK5' }, 32);
drawn('two kings against one: 5 moves each', { fen: 'W:WK49,K48:BK5' }, 10);
drawn('Frisian, two kings against one: 7 moves each', { variant: 'frisian', fen: 'W:WK49,K48:BK5' }, 14);
drawn('Frisian, king against king: 2 moves each', { variant: 'frisian', fen: 'W:WK49:BK5' }, 4);
drawn('Brazilian, two kings against one: 5 moves each', { variant: 'brazilian', fen: 'W:WK32,K31:BK4' }, 10);
drawn('Russian, two kings against one: 5 moves each', { variant: 'russian', fen: 'W:WK32,K31:BK4' }, 10);
{ const x = new PlayGame(S({ variant: 'russian', fen: 'W:W10,32:B6,8,12' })); mv(x, '10x1'); check('Russian game goes on after a capture', x.playing && x.pos.board[1] === 'W', x.pos.fen()); }
{ const x = new PlayGame(S({ fen: 'W:WK49:BK5' })), go = (t: string) => mv(x, t); const seq = ['49-44', '5-10', '44-49', '10-5']; seq.forEach(go); check('not yet three times', !x.threefold); seq.forEach(go); check('the same position three times', x.threefold && x.playing); }
{ // promotion that makes the first king starts the count of 5 moves after itself
  const v = VARIANTS.standard, p = Position.fromFen(v, 'W:W6:BK50'), m = p.legalMoves()[0], d = drawingAfter(p, m, p.play(m), { line: ['a', 'b', 'c'], limit: 50, diagonal: { w: 0, b: 0 } }); check('a promotion starts the count again', d.limit === 10 && d.line.length === 1, d); }
{ const v = VARIANTS.brazilian, p = Position.fromFen(v, 'W:WK32,K31,K30:BK4'), l = drawingAfter(p, { from: 32, to: 28, path: [28], captured: [], king: true }, Position.fromFen(v, 'B:WK28,K31,K30:BK4'), { line: [], limit: 30, diagonal: { w: 0, b: 9 } }); check('Brazilian, three against one on the long diagonal: 5 moves each', l.limit === 10, l); }

// Dameo and Altai draughts
{
  const D = (fen: string) => new PlayGame(S({ variant: 'dameo', fen })), all = (x: PlayGame, t: string) => t.split(' ').forEach(m => mv(x, m));
  // the next three are PlayStrategy's own tests (DameoVariantTest.scala)
  let x = D('W:WKd3:Bc3,Ke8'); all(x, 'd3xb3 e8-h8 b3-b5 h8-h3'); check('Dameo: king against king goes on for 4 half-moves', x.playing); all(x, 'b5-d5'); check('Dameo: then it is a draw', x.status === 'draw', x.status);
  x = D('W:WKb4,Kb5:BKe7,f8'); all(x, 'b4-b3 e7-e8 b3-b4 e8-e7 b4-b3 e7-e8 b3-b4 e8-e7'); check('Dameo: the same position for the third time', x.threefold);
  x = D('B:WKa1,Kg8,Kh8:BKb1,Kc1,Kd1,Ke1,Kf1,Kg1,g2,Kh1,Kh2'); all(x, 'b1-c2 g8-a8 c2-b1 a8-g8 f1-f2 g8-a8 g2-f1');
  const tail = 'a8-g8 f2-c2 g8-a8 c2-f2 a8-g8 f2-c2 g8-a8 h2-d2 a8-g8 d2-f2 g8-a8 c2-d2 a8-g8 d2-c2 g8-a8 f2-e2 a8-g8 e2-g2 g8-a8 g2-h2 a8-g8 c2-e2 g8-a8 e2-g2 a8-g8 g2-e2 g8-a8 e2-d2 a8-g8 h2-f2 g8-a8 d2-b2 a8-g8 b2-e2 g8-a8 f2-h2 a8-g8 e2-d2 g8-a8 h2-g2 a8-g8 d2-c2 g8-a8 g2-e2 a8-g8 c2-b2 g8-a8 e2-f2 a8-g8'.split(' ');
  all(x, tail.join(' ')); check('Dameo: no draw before 50 king moves', x.playing, [x.status, tail.length]); all(x, 'f2-c2'); check('Dameo: but then', x.status === 'draw', x.status);
  const A = (fen: string) => new PlayGame(S({ variant: 'altai', fen }));
  x = A('W:W34,Y53:B27,Y10'); all(x, '34x20'); check('Altai: a shatra is left, so the game goes on', x.playing);
  x = A('W:WY34:B27,Y10'); all(x, '34x20'); check('Altai: two biys are a draw', x.status === 'draw', x.status);
  x = A('W:W39,Y53:BY10,24'); all(x, '53-48 10-14'); const loop = ['48-47 14-13', '47-48 13-14']; for (let i = 0; i < 24; i++) all(x, loop[i % 2]); check('Altai: 50 half-moves without a capture', x.playing, x.status); all(x, '48-47'); check('and 51', x.playing); all(x, '14-13'); check('Altai: 52 are a draw', x.status === 'draw', x.status);
  x = A('W:WY53:B49,Y17,30'); all(x, '53-42 49x35'); check('Altai: a jump and a capture between the same fields are kept apart', PlayGame.restore(JSON.parse(JSON.stringify(x.keep()))).pos.fen() === x.pos.fen()); 
  x = A('W:WY53:B49,Y17,30'); all(x, '53x42 17-16'); check('Altai: also the other way round', PlayGame.restore(JSON.parse(JSON.stringify(x.keep()))).pos.fen() === x.pos.fen());
}

// Turkish draughts and Artamonov's checkers
{
  const T = (fen: string) => new PlayGame(S({ variant: 'turkish', fen })), all = (x: PlayGame, t: string) => t.split(' ').forEach(m => mv(x, m));
  let x = T('W:Wa3,h1:Bb3,Kc8'); all(x, 'a3xc3'); check('Turkish: one piece each goes on while it can be taken', x.playing, x.status);
  x = T('W:Wa3,Kh1:Bb3,Kc8'); check('Turkish: the start is no draw', x.playing);
  x = T('W:Wa3:Bb3,Kh8'); all(x, 'a3xc3'); check('Turkish: one piece each is a draw', x.status === 'draw' && !x.winner, x.status);
  x = T('W:WKa1,b2:BKh8,g7'); for (let i = 0; i < 2; i++) { all(x, 'a1-a2 h8-h7 a2-a1'); check('Turkish: not yet, ' + i, x.playing); all(x, 'h7-h8'); } check('Turkish: the third time is a draw by itself', x.status === 'draw' && x.plies === 8, [x.status, x.plies]);
  x = T('W:Wb4,c2,Ka1:BKh8,g7'); for (let i = 0; i < 2; i++) all(x, 'b4-a4 h8-h7 a4-b4 h7-h8'); check('Turkish: men that go to and fro repeat as well', x.status === 'draw', [x.status, x.plies]);
  const d = drawingAfter(Position.fromFen(VARIANTS.turkish, 'W:Wb4,c2:Bg7,h7'), { from: 34, to: 26, path: [26], captured: [] }, Position.fromFen(VARIANTS.turkish, 'B:Wb5,c2:Bg7,h7'), { line: ['a', 'b'], limit: 100, diagonal: { w: 0, b: 0 } }); check('Turkish: a man forward starts the count again', d.line.length === 1 && d.limit === 100, d);
  const A = (fen: string) => new PlayGame(S({ variant: 'artamonov', fen }));
  const over = (fen: string) => { const y = A(fen), ms = y.pos.legalMoves(); y.play(ms[0], 0); return [y.status, y.winner || '']; };
  const quietLast = (t: string) => over('W:WK1,K32:B:T' + t + ',0,29'); // the last of the 30 half-moves
  check('Artamonov: at the end more pieces win', JSON.stringify([quietLast('12,10'), quietLast('10,12'), quietLast('11,11')]) === '[["mate","w"],["mate","b"],["draw",""]]', [quietLast('12,10'), quietLast('10,12'), quietLast('11,11')]);
  let long = 0, bad3 = 0; for (let i = 0; i < 300; i++) { const y = A(''); while (y.playing) { const ms = y.pos.legalMoves(); y.play(ms[Math.floor(Math.random() * ms.length)], 0); } long = Math.max(long, y.plies);
    const t = y.pos.taken, w = t.w > t.b ? 'w' : t.w < t.b ? 'b' : undefined; if (y.winner !== w || JSON.stringify(PlayGame.restore(JSON.parse(JSON.stringify(y.keep()))).keep()) !== JSON.stringify(y.keep())) bad3++; }
  check('Artamonov: 300 random games end, with the right winner', !bad3, bad3); console.log('     longest', long);
}

// thinking time
const avg = (x: PlayGame) => { let t = 0; for (let i = 0; i < 4000; i++) t += thinkingTime(x); return t / 4000 / 1000; };
const mid = (o: Partial<Setup>) => { const x = new PlayGame(S({ fen: 'W:W28,32,33,37,38,39,42,43,48:B8,9,12,13,14,18,19,23,24', ...o })); x.moves.length = 0; return x; };
const late = (o: Partial<Setup>) => { const x = mid(o); (x as any).moves = new Array(20).fill(x.pos.legalMoves()[0]); return x; };
const a = (['none', 'short', 'normal', 'long'] as const).map(t => avg(late({ think: t }))); console.log('     seconds without a clock:', a.map(x => x.toFixed(1)).join(' '));
check('none is nothing, the others go up', a[0] === 0 && a[0] < a[1] && a[1] < a[2] && a[2] < a[3], a);
for (const [i, inc] of [[60, 0], [180, 2], [600, 0], [1800, 10]]) console.log('     ' + i / 60 + '+' + inc + ':', (['short', 'normal', 'long'] as const).map(t => avg(late({ think: t, clock: { initial: i, increment: inc } })).toFixed(1)).join(' '));
let worst = 1; for (const ms of [100, 600, 1000, 3000, 20000, 60000]) { const x = late({ think: 'long', clock: { initial: 60, increment: 0 } }); x.left.w = ms; for (let i = 0; i < 500; i++) worst = Math.min(worst, 1 - Math.max(thinkingTime(x), searchLimit(x) * 1000) / ms); }
check('thinking never uses up the clock', worst > 0.6, worst);
{ // a whole 1+0 game: the engine's clock lasts for 100 moves
  const x = late({ think: 'long', clock: { initial: 60, increment: 0 } }); let n = 0; while (x.left.w > 500 && n < 500) { x.left.w -= Math.max(thinkingTime(x), searchLimit(x) * 1000) + 30; n++; } check('1+0 lasts for more than 80 moves', n > 80, n);
}
process.exit(bad ? 1 : 0);
