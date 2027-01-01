/**
 * Frisian draughts on 10x10: what usually happens from here, fitted to 8,224 games between players on lidraughts.org
 * (2026-12, every position scored by Fryske with 10,000 nodes). Scores are in men (+1.00 = one man up).
 *
 * Early in the game: which endgame is coming, judged when both sides are first down to 7 pieces: White better, equal
 * (score within half a man) or Black better. A game that ended before that counts for its winner as that side being
 * better. From then on: the chances to win, to draw and to lose.
 */
export const ENDGAME_MEN = 7;

const logistic = (x: number) => 1 / (1 + Math.exp(-x));
const dot = (w: number[], x: number[]) => w.reduce((sum, v, i) => sum + v * x[i], 0);

const REACH = [1.24519, 0.31022, -9.36886, -2.71111, 0.24005, 2.84321, -0.31456, 5.96249];

/** Chance (0..1) of an equal endgame; `pieces`: all pieces on the board, `score`: from either side. */
export function endgameChance(pieces: number, score: number): number {
  const n = pieces / 40, s = Math.min(6, Math.abs(score));
  return logistic(dot(REACH, [1, n, n * n, s, s * s, s * n, s * s * n, n * n * n]));
}

const AHEAD = [-2.27512, 4.87716, -3.82399, 0.9351, 2.3945, -3.52649, 1.80678, 0.04177, -0.03958, -0.02621, 0.02355];

function ahead(pieces: number, score: number): number {
  const n = pieces / 40, s = Math.max(-6, Math.min(6, score));
  return logistic(dot(AHEAD, [1, n, n * n, n * n * n, s, s * n, s * n * n, s * s, s * s * n, s * s * s, s * s * s * n]));
}

/**
 * Chances (0..1) of an endgame in which White is better, of an equal one, and of one in which Black is better; they
 * add up to 1. `score` is from White's side.
 */
export function endgameSides(pieces: number, score: number): [number, number, number] {
  const equal = endgameChance(pieces, score), white = ahead(pieces, score), black = ahead(pieces, -score);
  const share = (1 - equal) / (white + black);
  return [white * share, equal, black * share];
}

const WIN = [-2.62765, 5.1812, -2.83152, 1.09728, -1.32345, 0.08221, -0.09005, -0.00753, 0.01614, 0.78964];

function win(pieces: number, score: number): number {
  const n = pieces / 14, s = Math.max(-4, Math.min(4, score));
  return logistic(dot(WIN, [1, n, n * n, s, s * n, s * s, s * s * n, s * s * s, s * s * s * n, s * n * n]));
}

/** Win, draw and loss (0..1) in the endgame for the side whose score is given. */
export function endgameResult(pieces: number, score: number): [number, number, number] {
  const n = Math.max(2, Math.min(14, pieces)), w = win(n, score), l = win(n, -score);
  return [w, Math.max(0, 1 - w - l), l];
}

/** Whole percentages that add up to 100. */
export function percents(parts: number[]): number[] {
  const exact = parts.map(p => p * 100), out = exact.map(Math.floor);
  const order = exact.map((_, i) => i).sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]));
  for (let k = 0, left = Math.round(exact.reduce((a, b) => a + b, 0)) - out.reduce((a, b) => a + b, 0); k < left; k++) out[order[k]]++;
  return out;
}
