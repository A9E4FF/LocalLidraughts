// Games between two engines for the Live Engine screen: openings, the end of a game and the score of a pairing.
// No window and no engine process here; src/live.ts drives them.
import { PlayGame, Kept } from './play';
import { Position, VARIANTS, VariantKey, Move, Color } from './rules';
import { settle, material } from './judge';
import { Study } from './study';
import { parsePdn } from './pdn';

export const MOST_BOARDS = 8;
export interface Seat { engine: string; name: string }
export type Opening = 'random' | 'start' | 'book' | 'fen';
export interface LiveSettings {
  variant: VariantKey;
  a: Seat; b: Seat;                   // the two engines of the pairing; a has White in the first game of an opening
  depth: number;                      // 0 = no limit
  clock: { initial: number; increment: number } | null;
  movetime: number;                   // seconds for each move when there is no clock
  opening: Opening;
  fen: string;                        // opening 'fen'
}
export interface Start { fen: string; moves: string[] } // the moves as PlayGame keeps them
export interface Pairing { id: number; s: LiveSettings; spare?: Start; wins: [number, number]; draws: number } // wins of a and of b

export const RANDOM_PLIES = 4;
/** No game goes on for ever: after so many moves after the opening it is a draw. */
export const longest = (v: VariantKey) => (VARIANTS[v].size >= 12 ? 600 : 400);

/** A few random moves from the starting position. No move that loses material, counted to the end of the captures that follow. */
export function randomOpening(v: VariantKey, random: () => number = Math.random): Start {
  const g = new PlayGame(setupOf(v, '', 'random'));
  for (let i = 0; i < RANDOM_PLIES && g.playing; i++) {
    const p = g.pos, have = material(p), legal = p.legalMoves();
    const worth = legal.map(m => -settle(p.play(m)) - have), most = Math.max(...worth);
    const fit = legal.filter((_, k) => worth[k] >= Math.min(0, most));
    g.play(fit[Math.floor(random() * fit.length)], 0);
  }
  return { fen: '', moves: g.keep().moves };
}
const setupOf = (variant: VariantKey, fen: string, name: string) =>
  ({ variant, fen, engine: '', engineName: name, depth: 1, clock: null, think: 'none' as const, color: 'w' as Color });

export interface LiveGame { game: PlayGame; white: 'a' | 'b'; opening: number /* half-moves of the opening */; why?: string; scored?: boolean }

/** Each opening is played twice, the second time with the colours changed. `draw` gives a new opening. */
export function nextGame(p: Pairing, draw: () => Start): LiveGame {
  const second = !!p.spare, start = p.spare || draw();
  p.spare = second || p.s.a.engine === p.s.b.engine ? undefined : start;
  const white = second ? 'b' : 'a', s = p.s;
  const seat = s[white], setup = { ...setupOf(s.variant, start.fen, seat.name), engine: seat.engine, clock: s.clock ? { ...s.clock } : null };
  const zero = { w: 0, b: 0 }, ms = s.clock ? (s.clock.initial || s.clock.increment) * 1000 : 0;
  const game = PlayGame.restore({ setup, moves: start.moves, times: [zero, ...start.moves.map(() => zero)].map(() => ({ w: ms, b: ms })), status: 'started' });
  return { game, white, opening: start.moves.length };
}

export const nameOf = (p: Pairing, g: LiveGame, c: Color) => p.s[(c === 'w') === (g.white === 'a') ? 'a' : 'b'].name;
export const seatOf = (p: Pairing, g: LiveGame, c: Color) => p.s[(c === 'w') === (g.white === 'a') ? 'a' : 'b'];

const placed = (p: Position) => p.turn + p.board.join(',') + (p.variant.shared ? p.taken.w + ':' + p.taken.b : '');
/** Ends a game that would go on for ever: the same position for the third time, or too many moves. */
export function adjudicate(g: LiveGame) {
  const game = g.game;
  if (!game.playing) return;
  const now = placed(game.pos);
  if (game.positions.filter(p => placed(p) === now).length >= 3) { game.end('draw'); g.why = 'Same position three times'; }
  else if (game.plies - g.opening >= longest(game.pos.variant.key)) { game.end('draw'); g.why = longest(game.pos.variant.key) + ' half-moves played'; }
}
export function playMove(g: LiveGame, m: Move, ms: number) { g.game.play(m, ms); adjudicate(g); }

export function result(g: LiveGame): '1-0' | '0-1' | '1/2-1/2' | '*' {
  const { status, winner } = g.game;
  return status === 'started' || status === 'aborted' ? '*' : winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '1/2-1/2';
}
/** Adds the finished game to the score of its pairing, once. */
export function score(p: Pairing, g: LiveGame) {
  if (g.scored || result(g) === '*') return;
  g.scored = true;
  const w = g.game.winner;
  if (!w) p.draws++; else p.wins[(w === 'w') === (g.white === 'a') ? 0 : 1]++;
}
export function resultText(g: LiveGame): string {
  const { status, winner } = g.game, side = winner === 'w' ? 'White' : 'Black', other = winner === 'w' ? 'Black' : 'White';
  if (status === 'aborted') return 'Stopped';
  if (!winner) return 'Draw' + (g.why ? ': ' + g.why.toLowerCase() : '');
  return side + ' wins' + (status === 'outoftime' ? ': ' + other + ' is out of time' : '');
}

// ---- the match between two engines and the Elo difference it shows ----
/** The finished games between two engines under the same conditions. Wins and losses are those of `a`. */
export interface Match { key: string; variant: VariantKey; a: Seat; b: Seat; depth: number; clock: LiveSettings['clock']; movetime: number; wins: number; draws: number; losses: number }

/** Adds a finished game to its match. Boards added later with the same engines and time count to the same one, whichever engine was named first. */
export function count(matches: Match[], p: Pairing, g: LiveGame) {
  if (result(g) === '*') return;
  const s = p.s, time = s.clock ? s.clock.initial + '+' + s.clock.increment : s.movetime + 's';
  const key = [s.variant, [s.a.engine, s.b.engine].sort().join(' '), time, s.depth].join('|');
  let m = matches.find(x => x.key === key);
  if (!m) matches.push(m = { key, variant: s.variant, a: s.a, b: s.b, depth: s.depth, clock: s.clock, movetime: s.movetime, wins: 0, draws: 0, losses: 0 });
  const w = g.game.winner;
  if (!w) m.draws++; else if (((w === 'w') === (g.white === 'a')) === (m.a.engine === s.a.engine)) m.wins++; else m.losses++;
}

export interface Elo { elo: number; low: number; high: number } // low and high: the 95% confidence interval; -Infinity and Infinity = no limit
const eloOf = (score: number) => (score <= 0 ? -Infinity : score >= 1 ? Infinity : -400 * Math.log10(1 / score - 1));
/**
 * How much stronger the first engine is, from its wins, draws and losses: the Elo difference that fits the score, and the range of
 * differences that fit 19 matches in 20 (normal approximation). Undefined as long as one side has every point.
 */
export function eloDifference(wins: number, draws: number, losses: number): Elo | undefined {
  const n = wins + draws + losses;
  if (!n) return;
  const score = (wins + draws / 2) / n;
  if (score <= 0 || score >= 1) return;
  // how much the results vary. Half a game of each result is added, so that a few equal results do not look certain
  const all = n + 1.5, mean = (wins + 0.5 + (draws + 0.5) / 2) / all;
  const spread = ((wins + 0.5) * (1 - mean) ** 2 + (draws + 0.5) * (0.5 - mean) ** 2 + (losses + 0.5) * mean ** 2) / all;
  const half = 1.959964 * Math.sqrt(spread / n);
  return { elo: eloOf(score), low: eloOf(score - half), high: eloOf(score + half) };
}
const signed = (x: number) => (!isFinite(x) ? 'no limit' : (Math.round(x) > 0 ? '+' : Math.round(x) < 0 ? '\u2212' : '') + Math.abs(Math.round(x)));
export function eloText(wins: number, draws: number, losses: number): string {
  const e = eloDifference(wins, draws, losses);
  return e ? 'Elo ' + signed(e.elo) + ' (95%: ' + signed(e.low) + ' to ' + signed(e.high) + ')' : 'Elo: not yet, one side has every point';
}

/** Games as PDN, each a chapter of one study, named after the players and the result. */
export function gamesStudy(name: string, pdns: string[], description = ''): Study {
  const study = new Study();
  study.name = name; study.description = description;
  for (const text of pdns) {
    const game = parsePdn(text), h = game.headers;
    study.add(game, h.White + ' \u2013 ' + h.Black + (h.Result === '*' ? ', unfinished' : ', ' + h.Result));
  }
  return study;
}

export interface KeptLive { kept: Kept; white: 'a' | 'b'; opening: number; why?: string; scored?: boolean }
export const keep = (g: LiveGame): KeptLive => ({ kept: g.game.keep(), white: g.white, opening: g.opening, why: g.why, scored: g.scored });
export const restore = (k: KeptLive): LiveGame => ({ game: PlayGame.restore(k.kept), white: k.white, opening: k.opening, why: k.why, scored: k.scored });
