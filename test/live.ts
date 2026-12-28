// Openings, endings and scores of the Live Engine games (core/live.ts).
import { nextGame, randomOpening, playMove, result, score, keep, restore, longest, nameOf, Pairing, LiveSettings, RANDOM_PLIES, LiveGame, Match, count, eloDifference, eloText, gamesStudy } from '../core/live';
import { Game } from '../core/tree';
import { writePdn } from '../core/pdn';
import { studyToJson, studyFromJson } from '../core/study';
import { VARIANTS, VariantKey, Position } from '../core/rules';
import { material, settle } from '../core/judge';

let bad = 0; const check = (name: string, ok: boolean, info?: any) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
let seed = 7; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const s = (variant: VariantKey, more: Partial<LiveSettings> = {}): LiveSettings => ({ variant, a: { engine: 'x', name: 'X' }, b: { engine: 'y', name: 'Y' }, depth: 0, clock: null, movetime: 1, opening: 'random', fen: '', ...more });

for (const v of Object.keys(VARIANTS) as VariantKey[]) {
  const lines = new Set<string>(); let lost = 0, short = 0;
  for (let i = 0; i < 30; i++) {
    const p: Pairing = { id: 1, s: s(v), wins: [0, 0], draws: 0 }, g = nextGame(p, () => randomOpening(v, random));
    lines.add(g.game.keep().moves.join()); if (g.game.plies !== RANDOM_PLIES) short++;
    if (!VARIANTS[v].shared && settle(g.game.pos) - material(Position.initial(VARIANTS[v])) < -1) lost++; // Frisian against International does not start level
  }
  check(v + ': random openings differ, have ' + RANDOM_PLIES + ' half-moves and lose no material', lines.size > 5 && !short && !lost, [lines.size, short, lost]);
}
{ // each opening twice, colours changed; the score goes to the engine, not to the colour
  const p: Pairing = { id: 1, s: s('standard', { clock: { initial: 60, increment: 1 } }), wins: [0, 0], draws: 0 };
  const draw = () => randomOpening('standard', random), one = nextGame(p, draw), two = nextGame(p, draw), three = nextGame(p, draw);
  check('the second game repeats the opening with colours changed', one.white === 'a' && two.white === 'b' && one.game.keep().moves.join() === two.game.keep().moves.join() && nameOf(p, two, 'w') === 'Y' && nameOf(p, one, 'w') === 'X');
  check('the third has a new one', three.white === 'a' && three.game.keep().moves.join() !== one.game.keep().moves.join());
  check('clocks start full', one.game.left.w === 60000 && one.game.left.b === 60000);
  one.game.resign('b'); score(p, one); score(p, one); two.game.resign('b'); score(p, two);
  check('wins are counted once, for the engine', p.wins[0] === 1 && p.wins[1] === 1 && result(one) === '1-0', p);
  const back = restore(JSON.parse(JSON.stringify(keep(three))));
  check('a kept game comes back', back.game.keep().moves.join() === three.game.keep().moves.join() && back.white === three.white && back.opening === three.opening);
}
{ // the same position three times
  const p: Pairing = { id: 1, s: s('frisian', { opening: 'fen' }), wins: [0, 0], draws: 0 };
  const g: LiveGame = nextGame(p, () => ({ fen: Position.fromFen(VARIANTS.frisian, 'W:WK46,K47,K48,K49:BK2,K3,K4,K5').fen(), moves: [] }));
  const go = (from: number, to: number) => { const m = g.game.pos.legalMoves().find(x => x.from === from && x.to === to); if (!m) throw new Error('no move ' + from + '-' + to + ' ' + g.game.pos.legalMoves().map(x => x.from + '-' + x.to)); playMove(g, m, 0); };
  const q = g.game.pos.legalMoves().find(m => !m.captured.length && !g.game.pos.play(m).legalMoves()[0].captured.length)!;
  const a = g.game.pos.play(q), r = a.legalMoves().find(m => !m.captured.length && !a.play(m).legalMoves()[0].captured.length)!;
  for (let i = 0; i < 2 && g.game.playing; i++) { go(q.from, q.to); go(r.from, r.to); go(q.to, q.from); go(r.to, r.from); }
  check('third repetition is a draw', g.game.status === 'draw' && /three times/.test(g.why || ''), [g.game.status, g.game.plies]);
}
{ // random play ends every game
  for (const v of ['standard', 'brazilian', 'frisian', 'frisian14', 'altai', 'turkish', 'artamonov', 'dameo', 'russian'] as VariantKey[]) {
    const p: Pairing = { id: 1, s: s(v), wins: [0, 0], draws: 0 }, g = nextGame(p, () => randomOpening(v, random));
    while (g.game.playing) { const l = g.game.pos.legalMoves(); playMove(g, l[Math.floor(random() * l.length)], 0); }
    check(v + ': a game ends', result(g) !== '*' && g.game.plies - g.opening <= longest(v), [g.game.status, g.game.plies]);
  }
}
{ // Elo difference and its interval
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const even = eloDifference(10, 20, 10)!, ahead = eloDifference(60, 20, 20)!, more = eloDifference(600, 200, 200)!;
  check('an even score is 0, with the same room on both sides', even.elo === 0 && near(even.low, -even.high) && even.high > 50 && even.high < 100, even);
  check('70% is +147', near(ahead.elo, 147.2) && ahead.low > 70 && ahead.low < ahead.elo && ahead.high > ahead.elo && ahead.high < 240, ahead);
  check('more games, narrower interval', near(more.elo, ahead.elo) && more.high - more.low < (ahead.high - ahead.low) / 2.8, more);
  const swapped = eloDifference(20, 20, 60)!;
  check('the other engine sees the same with the sign changed', near(swapped.elo, -ahead.elo) && near(swapped.low, -ahead.high), swapped);
  check('no number while one side has every point', !eloDifference(3, 0, 0) && !eloDifference(0, 0, 0) && /every point/.test(eloText(0, 0, 2)));
  check('a few equal results are not certain', eloDifference(0, 4, 0)!.high > 100, eloDifference(0, 4, 0));
  check('the text', eloText(60, 20, 20).startsWith('Elo +147 (95%: +') && eloText(1, 0, 1).includes('no limit'), [eloText(60, 20, 20), eloText(1, 0, 1)]);
}
{ // one match for two engines, whichever is named first
  const matches: Match[] = [], one: Pairing = { id: 1, s: s('standard'), wins: [0, 0], draws: 0 };
  const other: Pairing = { id: 2, s: s('standard', { a: one.s.b, b: one.s.a }), wins: [0, 0], draws: 0 };
  const g = nextGame(one, () => randomOpening('standard', random)), h = nextGame(other, () => randomOpening('standard', random));
  g.game.resign('b'); h.game.resign('b'); count(matches, one, g); count(matches, other, h);
  check('one match, a win for each engine', matches.length === 1 && matches[0].wins === 1 && matches[0].losses === 1, matches);
  const slow: Pairing = { id: 3, s: s('standard', { movetime: 5 }), wins: [0, 0], draws: 0 }, k = nextGame(slow, () => randomOpening('standard', random));
  k.game.end('draw'); count(matches, slow, k);
  check('another time is another match', matches.length === 2 && matches[1].draws === 1, matches);
}
{ // games as a study file: every variant comes back move for move
  const pdns: string[] = [], plies: string[] = [];
  for (const v of Object.keys(VARIANTS) as VariantKey[]) for (let i = 0; i < 5; i++) {
    const p: Pairing = { id: 1, s: s(v), wins: [0, 0], draws: 0 }, g = nextGame(p, () => randomOpening(v, random));
    while (g.game.playing) { const l = g.game.pos.legalMoves(); playMove(g, l[Math.floor(random() * l.length)], 0); }
    const game = new Game(VARIANTS[v]); let at: number[] = []; for (const m of g.game.moves) at = game.addMove(at, m);
    game.headers = { Event: 'Live Engine game', White: 'X', Black: 'Y', Result: result(g) };
    pdns.push(writePdn(game)); plies.push(v + ' ' + game.nodeAt(game.mainline()).fen);
  }
  const study = studyFromJson(studyToJson(gamesStudy('Engine games', pdns, 'X 1 : 0 Y')));
  const back = study.chapters.map(c => c.game.variant.key + ' ' + c.game.nodeAt(c.game.mainline()).fen);
  const wrong = plies.filter((x, i) => x !== back[i]);
  check('a study of engine games keeps every game to its last position', study.chapters.length === pdns.length && !wrong.length, [wrong.length, wrong.slice(0, 3)]);
  check('chapters carry players and result', /^X \u2013 Y, (1-0|0-1|1\/2-1\/2)$/.test(study.chapters[0].name) && study.description === 'X 1 : 0 Y', study.chapters[0].name);
}
if (bad) process.exit(1);
