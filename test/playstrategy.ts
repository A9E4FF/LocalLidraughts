// Games as PlayStrategy writes them (strategygames and lila on GitHub: Mind-Sports-Games).
import { parsePdn, writePdn } from '../core/pdn';
import { Study } from '../core/study';
let failed = 0;
const eq = (name: string, a: any, b: any) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error('FAIL', name, JSON.stringify(a), 'expected', JSON.stringify(b)); } else console.log('ok  ', name); };
const game = (variant: string, moves: string) => `[Event "Casual ${variant} game"]\n[Site "https://playstrategy.org/abcd1234"]\n[Date "2026.12.01"]\n[P1 "Anna"]\n[P2 "Ben"]\n[Result "1-0"]\n[P1Elo "1500"]\n[P2Elo "?"]\n[P1RatingDiff "+8"]\n[Variant "${variant}"]\n[TimeControl "300+3"]\n[ECO "?"]\n[Opening "?"]\n[Termination "Normal"]\n\n${moves} 1-0\n\n\n`;
const read = (variant: string, moves: string) => { const problems: string[] = [], g = parsePdn(game(variant, moves), problems); return { g, problems, v: g.variant.key, n: g.mainline().length }; };

let r = read('International', '1. 32-28 { [%clk 0:05:00] } 1... 19-23 { [%eval 0.17] [%clk 0:05:00] } 2. 28x19 { good [%clk 0:04:58] } 2... 14x23');
eq('international', [r.v, r.n, r.problems], ['standard', 4, []]);
eq('clocks and scores are left out', r.g.nodesAlong(r.g.mainline()).map(n => n.comment || ''), ['', '', '', 'good', '']);
eq('players', [r.g.headers.White, r.g.headers.Black, r.g.headers.WhiteElo, r.g.headers.WhiteRatingDiff, r.g.headers.P1], ['Anna', 'Ben', '1500', '+8', undefined]);
eq('written with the usual tags', /\[White "Anna"\][\s\S]*\[Black "Ben"\]|\[Black "Ben"\][\s\S]*\[White "Anna"\]/.test(writePdn(r.g)), true);
eq('Frisian', [read('Frisian', '1. 32-28 19-23').v, read('Frisian', '1. 32-28 19-23').problems], ['frisian', []]);
r = read('Frysk!', '1. 46-41 5-10');
eq('Frysk! starts with five men a side', [r.v, r.n, r.problems, r.g.startFen.replace(/[^,]/g, '').length], ['frisian', 2, [], 8]);
eq('Frysk! is saved with its position', parsePdn(writePdn(r.g)).mainline().length, 2);
r = read('Brazilian', '1. c3-d4 d6-c5 2. b2-c3 f6-g5'); eq('Brazilian', [r.v, r.n, r.problems], ['brazilian', 4, []]);
r = read('Russian', '1. c3-d4 d6-c5'); eq('Russian', [r.v, r.n, r.problems], ['russian', 2, []]);
r = read('Dameo', '1. d3d4 d6d5 2. e3e4 { [%clk 0:05:00] }'); eq('Dameo forced capture: a plain move is refused', r.problems.length, 1);
r = read('Dameo', '1. d3d4 e6e5 2. c3c4 { [%clk 0:05:00] } 2... f6f5'); eq('Dameo moves', [r.v, r.n, r.problems], ['dameo', 4, []]);
r = read('Dameo', '1. d3d4 d6d5 2. d4d6,d6b6'); eq('Dameo capture of two men', [r.n, r.problems, r.g.nodeAt(r.g.mainline()).san], [3, [], 'd4xb6']);
// as downloaded: one capture of two men is two moves, and the numbering is thrown off by it
r = read('Frisian', '1. 32-27 1... 19-24 2. 34-30 2... 20-25 3. 30x19 3... 13x24 4. 33-29 4... 24x33 5. 38x29 5... 18-23 6. 29x18 6... 8x28 { [%clk 0:04:48] } 7. 28x26 { [%clk 0:04:56] } 7... 39-34 8. 17-21');
eq('a capture written jump by jump', [r.n, r.problems], [14, []]);
eq('other names of variants the app does not have', ['BRKTHRU', 'Spanish', 'American/English'].map(v => { try { read(v, ''); return false; } catch { return true; } }), [true, true, true]);
let threw = ''; try { read('Antidraughts', '1. 32-28'); } catch (e: any) { threw = e.message; }
eq('a variant the app does not have', /does not have/.test(threw), true);
const st = new Study(), left: string[] = [];
st.addFromPdn(game('International', '1. 32-28') + game('Pool', '1. c3-d4') + game('Frisian', '1. 32-28'), left);
eq('a file of several games', [st.chapters.map(c => c.game.variant.key), st.chapters[0].name, left.length], [['standard', 'frisian'], 'Anna – Ben', 1]);
process.exit(failed ? 1 : 0);
