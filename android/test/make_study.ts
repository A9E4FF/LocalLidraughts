// A study with a chapter for every kind of draughts, with variations inside variations, comments, symbols and arrows.
import { Study, studyToJson } from '../../core/study';
import { Game } from '../../core/tree';
import { key, VARIANTS, VariantKey } from '../../core/rules';

let seed = 7;
const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const s = new Study(); s.name = 'All kinds of draughts <b>&'; s.description = 'One chapter for every kind.';
const play = (g: Game, p: number[], n: number) => { for (let i = 0; i < n; i++) { const l = g.position(p).legalMoves(); if (!l.length) break; p = g.addMove(p, l[rnd(l.length)]); } return p; };
const make = (v: VariantKey, name: string, fen?: string) => {
  const g = new Game(VARIANTS[v], fen); g.headers = { White: 'Ann', Black: 'Bob', WhiteElo: '1900', Result: '1/2-1/2', Site: '?' };
  const main = play(g, [], 90);
  for (const at of [0, 5, 6, 12]) { const p = play(g, main.slice(0, at), 5); play(g, p.slice(0, at + 2), 3); play(g, p.slice(0, at + 1), 2); }
  g.nodesAlong(main).forEach((n, i) => { if (i && i % 5 === 0) n.nags = [1 + (i / 5) % 6]; if (i && i % 9 === 0) n.comment = 'Comment <i>' + i + '</i>\nsecond line'; });
  const m = g.nodesAlong(main)[1].move!; g.nodesAlong(main)[1].shapes = [{ orig: key(m.from), dest: key(m.to), brush: 'green' }, { orig: key(m.to), brush: 'red' }];
  const c = s.add(g, name, v === 'russian' ? 'black' : 'white'); c.description = 'About ' + name; c.path = main.slice(0, 5);
};
for (const v of Object.keys(VARIANTS) as VariantKey[]) make(v, VARIANTS[v].name);
make('frisian', 'Black begins', 'B:W31,32,33,K45:B1,2,3,K6');
s.current = 2;
console.log(studyToJson(s));
