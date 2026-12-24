// "?!", "?" and "??" as lidraughts gives them (modules/analyse/src/main/Advice.scala).
import { lidraughtsFault, pieceCount } from '../core/judge';
let failed = 0;
const eq = (name: string, a: any, b: any) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.error('FAIL', name, JSON.stringify(a), 'expected', JSON.stringify(b)); } };
const from = (before: number) => (after: number) => lidraughtsFault({ cp: before }, { cp: after });
eq('from an equal position', [-37, -38, -75, -76, -154, -155].map(from(0)), [undefined, 'inaccuracy', 'inaccuracy', 'mistake', 'mistake', 'blunder']);
eq('from +2.00', [158, 157, 118, 117, 41, 39].map(from(200)), [undefined, 'inaccuracy', 'inaccuracy', 'mistake', 'mistake', 'blunder']);
eq('a better score is no fault', from(0)(300), undefined);
eq('scores count up to 10', from(2500)(1000), undefined);
eq('a lost win', [1000, 999, 601, 600, 0].map(cp => lidraughtsFault({ win: 5 }, { cp })), ['inaccuracy', 'mistake', 'mistake', 'blunder', 'blunder']);
eq('a slower win', lidraughtsFault({ win: 3 }, { win: 12 }), undefined);
eq('from a win to a loss', lidraughtsFault({ win: 3 }, { win: -4 }), 'blunder');
eq('into a forced loss', [-1000, -999, -601, -600, 0, 300].map(cp => lidraughtsFault({ cp }, { win: -5 })), ['inaccuracy', 'mistake', 'mistake', 'blunder', 'blunder', 'blunder']);
eq('lost anyway', [lidraughtsFault({ win: -9 }, { win: -2 }), lidraughtsFault({ win: -9 }, { cp: -300 })], [undefined, undefined]);
eq('finding a win', lidraughtsFault({ cp: 100 }, { win: 4 }), undefined);
eq('counting', [pieceCount('B:W31,K32,33:B1,K2:H0:F1:+0+0'), pieceCount('W:WK5:B:H0:F1')], [[3, 2], [1, 0]]);
if (failed) process.exit(1); console.log('judge ok');
