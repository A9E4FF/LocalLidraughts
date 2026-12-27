// The tactics finder without a window: known combinations, positions without one, and rules that agree with ours.
import { describe, findTactics, load } from '../core/tactics';
import { hubMove } from '../core/analysis';
import { Position, VARIANTS } from '../core/rules';
let failed = 0;
const check = (name: string, ok: boolean, info?: any) => { if (!ok) { failed++; console.error('FAIL', name, info === undefined ? '' : JSON.stringify(info)); } };
const V = VARIANTS.frisian;
const best = (p: Position) => findTactics(p).find(t => !t.exchange);
const fromHub = (t: string) => { const p = new Position(V); p.turn = t[0] === 'W' ? 'w' : 'b'; for (let i = 1; i <= 50; i++) p.board[i] = (t[i] === 'e' ? '' : t[i]) as any; return p; };
const wrong: string[] = []; const said = console.error; console.error = (...a: any[]) => { if (/^tactics finder/.test(a[0])) wrong.push(a[0]); else said(...a); };
(async () => {
  check('nothing before it is loaded', !best(Position.initial(V)));
  await load();
  // from the matches of the engine this finder was made for
  for (const [name, at, line, text] of [
    ['three offers, then four pieces and a king', 'Wbbebeeeebeeeeebbeeeeeeewebeeeeeweeeeeeewweeewewwee', '24-20 15x24 41-36 26x46 40-34 46x40 45x5', 'a king'],
    ['two offers', 'Beeeebbbbebbbeebbbeeeeeeeeeebbwweeeewweewewewwwwwee', '28-32 42x13 17-21 30x28 21x3', ''],
    ['three offers, the capture ends as a king', 'Bebbbeeeeeebebeeeeeebeeeeewwwbbeeeeeweeewwweeeeeeew', '11-16 26x6 29-34 40x29 13-18 28x8 30x48 6-1 2x13', ''],
  ]) {
    const p = fromHub(at), t = best(p), told = t ? t.line.map(m => hubMove(m).split('x').slice(0, 2).join('x')).join(' ') : '';
    check(name, told.startsWith(line), told); check(name + ', text', !!t && describe(t, 'White', 'Black').includes(text), t && describe(t, 'White', 'Black'));
  }
  check('start position', !best(Position.initial(V)));
  check('a capture is due', !findTactics(Position.fromFen(V, 'W:W28,32,33:B22,23,10')).length);
  check('no pieces to move', !findTactics(Position.fromFen(V, 'W:W:B1')).length);
  check('other games', !findTactics(Position.fromFen(VARIANTS.standard, 'W:W31,32:B1,2')).length);
  const list = findTactics(Position.fromFen(V, 'B:W26,27,32,33,34,35,36,37,38,39,40,42,43,44,45,46,48,49,50:B2,3,4,5,6,7,8,9,10,11,12,13,15,16,17,18,19,20,25'));
  check('exchanges are found, the best by the rough score first', list.length === 3 && list.every(t => t.exchange) && list.every((t, i) => !i || list[i - 1].gain >= t.gain), list.map(t => [hubMove(t.line[0]), t.exchange, t.gain]));
  check('an exchange costs no pieces', list.filter(t => t.exchange).every(t => t.pieces >= 0 && t.finished));
  // random games: every line must be legal by our own rules, kings and their three moves included
  let seed = 5, found = 0; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  for (let game = 0; game < 150; game++) {
    let p = Position.initial(V);
    for (let i = 0; i < 160; i++) { const l = p.legalMoves(); if (!l.length) break; found += findTactics(p, 1000).length; p = p.play(l[rnd(l.length)]); }
  }
  check('lines are legal', !wrong.length, wrong.slice(0, 3)); check('random games have combinations', found > 300, found);
  console.log(failed ? failed + ' FAILED' : 'tactics finder: all passed (' + found + ' lines in random games)'); process.exit(failed ? 1 : 0);
})();
