// The chances under the board in Frisian draughts: close to what happened in the games they were fitted to.
import { endgameChance, endgameResult, endgameSides, percents } from '../core/chances';
let bad = 0;
const check = (name: string, ok: boolean, info?: unknown) => { if (!ok) { bad++; console.error('FAIL', name, info); } };
const near = (name: string, got: number[], want: number[], by = 8) => check(name, got.every((g, i) => Math.abs(g * 100 - want[i]) <= by), got.map(g => Math.round(g * 100)));
// measured: 16%, 22%, 51%, 2% of the games
near('level, 36 pieces', [endgameChance(36, 0)], [16]);
near('level, 28 pieces', [endgameChance(28, 0)], [22]);
near('level, 16 pieces', [endgameChance(16, 0)], [51]);
near('three men up, 16 pieces', [endgameChance(16, 3)], [2], 4);
// measured: White better, equal, Black better
near('which endgame, level, 30 pieces', endgameSides(30, 0), [41, 19, 39]);
near('which endgame, a man up, 20 pieces', endgameSides(20, 1), [61, 22, 17]);
near('which endgame, a man down, 16 pieces', endgameSides(16, -2), [5, 9, 86]);
near('level, 3 pieces', endgameResult(3, 0), [13, 72, 15]);
near('level, 6 pieces', endgameResult(6, 0), [28, 43, 28]);
near('a man up, 6 pieces', endgameResult(6, 1), [44, 33, 23]);
near('three men up, 12 pieces', endgameResult(12, 4), [90, 3, 7]);
for (let n = 2; n <= 40; n++) for (let s = -12; s <= 12; s += 0.25) {
  const c = endgameChance(n, s);
  check('chance in range', c >= 0 && c <= 1, [n, s, c]);
  const e = endgameSides(n, s);
  check('the three endgames', e.every(v => v >= 0) && Math.abs(e[0] + e[1] + e[2] - 1) < 1e-9 && e[1] === c, [n, s, e]);
  if (n > 14) continue;
  const [w, d, l] = endgameResult(n, s), [w2] = endgameResult(n, s + 0.25);
  check('adds up', w >= 0 && d >= 0 && l >= 0 && Math.abs(w + d + l - 1) < 0.002, [n, s, w, d, l]);
  check('a better score never wins less', w2 >= w - 0.005, [n, s, w, w2]);
}
check('percentages add up to 100', percents([1 / 3, 1 / 3, 1 / 3]).reduce((a, b) => a + b) === 100);
if (bad) process.exit(1);
console.log('chances: all tests passed');
