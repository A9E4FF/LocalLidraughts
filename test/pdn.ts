import { parsePdn, writePdn } from '../core/pdn';
import { Game } from '../core/tree';
import { VARIANTS, Position } from '../core/rules';
let failed = 0;
const eq = (name: string, a: any, b: any) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error('FAIL', name, JSON.stringify(a), 'expected', JSON.stringify(b)); } };
const H = '[GameType "20"]\n\n';
const read = (s: string) => { const problems: string[] = [], g = parsePdn(H + s, problems); return { g, problems, plies: g.mainline().length }; };
const plies = (name: string, s: string, n: number, bad = 0) => { const r = read(s); eq(name + ' plies', r.plies, n); eq(name + ' problems', r.problems.length, bad); return r; };
plies('plain', '1. 32-28 19-23 2. 28x19 14x23 *', 4);
let r = plies('attached symbols', '1. 32-28! 19-23? 2. 28x19!? 14x23 *', 4);
eq('symbols kept', r.g.nodesAlong(r.g.mainline()).map(n => n.nags), [[], [1], [2], [5], []]);
plies('no space after number', '1.32-28 19-23 2.28x19 14x23 1-1', 4);
r = plies('semicolon comment', '1. 32-28 ; good move\n19-23 2. 28x19 14x23 *', 4);
eq('comment kept', r.g.root.children[0].comment, 'good move');
r = plies('brace comment with ; and (', '1. 32-28 {a; b (c)} 19-23 *', 2); eq('comment', r.g.root.children[0].comment, 'a; b (c)');
r = plies('bad variation', '1. 32-28 (1. 1-50 19-23 (2. 31-27)) 19-23 2. 28x19 14x23 *', 4, 1); eq('bad variation dropped', r.g.root.children.length, 1);
r = plies('variation bad later', '1. 32-28 (1. 31-27 17-21 2. 50-1 1-7) 19-23 *', 2, 1); eq('good part kept', r.g.root.children[1].children.length, 1);
r = plies('nested', '1. 32-28 (1. 31-27 (1. 33-28)) 19-23 2. 28x19 14x23 *', 4); eq('nested children', r.g.root.children.length, 3);
r = plies('illegal main move', '1. 32-28 19-23 2. 33-29 14x23 *', 2, 1); eq('message', r.problems[0], 'The game was read up to move 2. 33-29, which is not a legal move there.');
for (const v of ['standard', 'brazilian', 'frisian', 'russian', 'dameo', 'altai', 'turkish', 'artamonov'] as const) for (let i = 0; i < 60; i++) {
  const g = new Game(VARIANTS[v]); let p: number[] = [];
  for (let k = 0; k < 90; k++) { const ms = g.position(p).legalMoves(); if (!ms.length) break; p = g.addMove(p, ms[Math.floor(Math.random() * ms.length)]); }
  const problems: string[] = [], b = parsePdn(writePdn(g), problems); eq('round trip ' + v, b.nodeAt(b.mainline()).fen, g.nodeAt(p).fen); eq('no problems', problems, []);
}
{ // Russian draughts: the game type, a1-h8 squares, colons, and captures of which only some squares are named
  const ru = (t: string) => { const problems: string[] = [], g = parsePdn('[GameType "25"]\n' + t, problems), last = g.nodeAt(g.mainline()); return { v: g.variant.key, n: g.mainline().length, problems, fen: last.fen, out: writePdn(g) }; };
  const a = ru('\n1. c3-d4 d6-c5 2. b2-c3 f6-g5 *'); eq('Russian by game type', [a.v, a.n, a.problems], ['russian', 4, []]);
  eq('Russian is written as such', [/\[Variant "Russian"\]/.test(a.out), /\[GameType "25"\]/.test(a.out)], [true, true]);
  eq('Russian by name', parsePdn('[Variant "Russian"]\n\n1. 22-18 *').variant.key, 'russian');
  const p = Position.fromFen(VARIANTS.russian, 'W:WKa1:Bb2,d4,d6,f6,f4'), ends = p.legalMoves();
  for (const m of ends) { const t = p.san(m), back = p.findSan(t)!; eq('move text ' + t, p.play(back).fen(), p.play(m).fen()); }
}
{ // Dameo and Altai draughts
  const out = writePdn(new Game(VARIANTS.dameo)); eq('Dameo by name, without a game type', [/\[Variant "Dameo"\]/.test(out), /GameType/.test(out), parsePdn(out).variant.key], [true, false, 'dameo']);
  const d = parsePdn('[Variant "Dameo"]\n[FEN "W:Wa1,Kb2:Bc7,Kh8:H0:F1"]\n\n1. a1-a2! {x} c7-d6 *'); eq('Dameo: a position in the file', [d.startFen, d.nodeAt(d.mainline()).san, d.root.children[0].nags, d.root.children[0].comment], ['W:WKb2,a1:BKh8,c7', 'c7-d6', [1], 'x']);
  eq('Altai by both names', ['Altai draughts', 'Shatra'].map(n => parsePdn('[Variant "' + n + '"]\n\n1. 42-35 9-27 *').mainline().length), [2, 2]);
}
{ // Turkish draughts and Artamonov's checkers
  const t = parsePdn('[GameType "30"]\n\n1. a3-a4 a6-a5 *'), out = writePdn(t); eq('Turkish by game type', [t.variant.key, t.mainline().length, /\[GameType "30"\]/.test(out), /\[Variant "Turkish"\]/.test(out)], ['turkish', 2, true, true]);
  eq('Turkish by names', ['Turkish draughts', 'Dama', 'Türk daması, Turkish'].map(n => parsePdn('[Variant "' + n + '"]\n\n1. a3-a4 *').variant.key), ['turkish', 'turkish', 'turkish']);
  eq('Dameo is not taken for it', parsePdn('[Variant "Dameo"]\n\n1. c3-c4 *').variant.key, 'dameo');
  const g = new Game(VARIANTS.artamonov); let p: number[] = []; for (let i = 0; i < 4; i++) p = g.addMove(p, g.position(p).legalMoves()[0]);
  const o = writePdn(g), b = parsePdn(o); eq('Artamonov by name, with the pieces taken', [/GameType/.test(o), b.variant.key, b.nodeAt(b.mainline()).fen, /:T2,2,/.test(b.nodeAt(b.mainline()).fen)], [false, 'artamonov', g.nodeAt(p).fen, true]);
}
if (failed) process.exit(1); console.log('pdn ok');
