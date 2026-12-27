// Game report: accuracy per player and a sentence that says why a move was good or bad. No UI in here.
// The accuracy formula is the public one of Lichess. The sentences follow an idea of Soberana (GPL-3.0,
// https://github.com/JefteHub/soberana): follow the engine's line to its last quiet position and count the pieces.
import { Position, Move, Color } from './rules';
import { combination, looks, sameMove } from './judge';

export type Cls = 'brilliant' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export const FAULTS: Cls[] = ['inaccuracy', 'mistake', 'blunder'];

/** 0..100 for one move that gave away `loss` percent of winning chances. */
export const moveAccuracy = (loss: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 2.1669));

/** Accuracy of a player: halfway between the plain and the harmonic mean, so that one disaster counts. */
export function accuracy(losses: number[]): number | undefined {
  const n = losses.length;
  if (!n) return;
  const a = losses.map(moveAccuracy);
  return (a.reduce((s, x) => s + x, 0) / n + n / a.reduce((s, x) => s + 1 / Math.max(1, x), 0)) / 2;
}

/** The squares in a move text: "3228", "32-28" and "28x19x10" are all read. */
export const squaresOf = (text: string): number[] => (/^\d+$/.test(text) ? text.match(/\d\d/g) || [] : text.match(/\d+/g) || []).map(Number);

/** The legal move an engine line means. Captures are matched by their landing squares, else by start and end. */
export function findMove(p: Position, text: string): Move | undefined {
  const s = squaresOf(text), end = s[s.length - 1];
  const from = p.legalMoves().filter(m => m.from === s[0]);
  if (s.length < 2) return from.length === 1 ? from[0] : undefined; // only the start was understood
  let c = from.filter(m => m.to === end);
  if (/[-x]/.test(text)) { const kind = c.filter(m => !m.captured.length === text.includes('-')); if (kind.length) c = kind; } // Altai draughts: both may be possible
  return c.find(m => m.path.join() === s.slice(1).join()) || c[0];
}

export interface Outcome { material: number; crowned: boolean; wins: boolean; plies: number }

/** What `side` has gained at the last quiet position of a line. */
export function outcome(start: Position, line: string[], side: Color, max = 12): Outcome {
  let p = start, material = 0, crowned = false;
  let quiet: Outcome = { material: 0, crowned: false, wins: false, plies: 0 };
  for (let i = 0; i < Math.min(max, line.length); i++) {
    const m = findMove(p, line[i]);
    if (!m) break;
    const mine = p.turn === side, man = p.board[m.from] === 'w' || p.board[m.from] === 'b';
    material += (mine ? 1 : -1) * m.captured.length;
    p = p.play(m);
    if (mine && man && (p.board[m.to] === 'W' || p.board[m.to] === 'B')) crowned = true;
    const next = p.legalMoves();
    if (!next.length) return { material, crowned, wins: p.winner() === side, plies: i + 1 };
    if (!next[0].captured.length) quiet = { material, crowned, wins: false, plies: i + 1 };
  }
  return quiet;
}

/** An engine line as moves, as far as it can be followed. */
export function readLine(p: Position, line: string[]): Move[] {
  const out: Move[] = [];
  for (const t of line) { const m = findMove(p, t); if (!m) break; out.push(m); p = p.play(m); }
  return out;
}

/** Length of the combination that starts with `m`: from the engine's line before the move, then from the one after it. */
export const lengthOf = (p: Position, m: Move, best: string[], reply: string[]) => combination(p, m, [readLine(p, best), [m].concat(readLine(p.play(m), reply))].filter(l => l.length && sameMove(l[0], m)));

/** How many pieces the mover is down at the worst moment of a line, after having had the chance to take back. */
export function invested(start: Position, line: string[], max = 12): number {
  let p = start, material = 0, worst = 0;
  for (let i = 0; i < Math.min(max, line.length); i++) {
    const m = findMove(p, line[i]);
    if (!m) break;
    material += (i % 2 ? -1 : 1) * m.captured.length;
    p = p.play(m);
    if (i % 2 === 0) worst = Math.min(worst, material);
  }
  return -worst;
}

export interface MoveFacts {
  before: Position;            // position before the move
  after: Position;             // and after it
  san: string;
  cls?: Cls;
  loss: number;                // percent of winning chances
  chance: number;              // the mover's winning chances after the move, 0..100
  cost?: string;               // said instead of the percentage, when the evaluation has no forced win
  best: string[];              // engine's line from `before`
  reply: string[];             // engine's line from `after`
  second?: string[];           // engine's second line from `before`
  wonBefore?: boolean;         // the engine saw a forced win for the mover
  lostAfter?: boolean;         // the engine sees a forced win for the opponent
  wonAfter?: boolean;
}

const CLEAR = 70; // winning chances of a side that is clearly better
const NAME: Record<Color, string> = { w: 'White', b: 'Black' };
const pieces = (n: number) => (n === 1 ? 'a piece' : n + ' pieces');
const VERDICT: Record<Cls, string> = { brilliant: 'is brilliant', good: 'is a good move', inaccuracy: 'is an inaccuracy', mistake: 'is a mistake', blunder: 'is a blunder' };

export function explain(f: MoveFacts): { title: string; text: string } {
  const me = f.before.turn, opp = f.after.turn, legal = f.before.legalMoves();
  const best = f.best.length ? findMove(f.before, f.best[0]) : undefined;
  const played = f.before.findSan(f.san);
  const same = !!best && !!played && sameMove(best, played);
  const bestSan = best ? f.before.san(best, legal) : '';
  if (legal.length === 1) return { title: f.san + ' was forced', text: 'It was the only legal move.' };
  const title = f.san + ' ' + (f.cls ? VERDICT[f.cls] : same ? 'is the best move' : 'is fine');
  // A line can stop in the middle of an exchange, so what it seems to win is only said when the evaluation agrees.
  const told = (o: Outcome, chance: number): Outcome => (o.wins || chance >= CLEAR ? o : { ...o, material: Math.min(0, o.material), crowned: false });
  const mine = told(outcome(f.before, f.best, me), f.chance + f.loss);
  if (f.cls && FAULTS.indexOf(f.cls) >= 0) {
    const out: string[] = [], theirs = told(outcome(f.after, f.reply, opp), 100 - f.chance), reply = f.reply.length ? findMove(f.after, f.reply[0]) : undefined;
    const net = theirs.material - (played ? played.captured.length : 0); // the move itself may have captured something
    const usual = -mine.material;                                        // what the opponent gets after the best move
    if (reply) {
      const r = 'After ' + f.after.san(reply) + ', ' + NAME[opp];
      if (theirs.wins || f.lostAfter) out.push(r + ' wins the game.');
      else if (net > 0 && net > usual) out.push(r + ' is ' + pieces(net) + ' up.');
      else if (theirs.crowned && !mine.crowned) out.push(r + ' gets a king.');
    }
    if (f.wonBefore && !f.wonAfter) out.push('The win is gone.');
    if (!out.length) out.push('It costs ' + (f.cost || Math.round(f.loss) + '% of the winning chances') + '.');
    if (bestSan && !same) out.push('Better was ' + bestSan + (mine.wins || f.wonBefore ? ', which wins.' : mine.material > 0 ? ', winning ' + pieces(mine.material) + '.' : mine.crowned ? ', which gets a king.' : '.'));
    return { title, text: out.join(' ') };
  }
  if ((f.cls === 'brilliant' || f.cls === 'good') && played && looks(f.before, played) < 0) {
    const given = invested(f.before, f.best), back = mine.wins ? ' The line wins.' : mine.material > 0 ? ' It comes out ' + pieces(mine.material) + ' ahead.' : '';
    return { title, text: (given ? 'It gives up ' + pieces(given) : 'It offers material') + ', and it is the only good move.' + (f.cls === 'brilliant' ? ' It starts a combination of ' + lengthOf(f.before, played, f.best, f.reply) + ' moves.' : '') + back };
  }
  if (f.cls === 'good' && played) {
    const other = f.second && f.second.length ? findMove(f.before, f.second[0]) : undefined;
    const trap = other && !sameMove(other, played) && looks(f.before, other) >= looks(f.before, played);
    return { title, text: 'It is the only good move.' + (trap ? ' ' + f.before.san(other!, legal) + ' looks just as safe, but is clearly worse.' : '') };
  }
  if (same) return { title, text: mine.wins ? 'The line wins.' : mine.material > 0 ? 'The line wins ' + pieces(mine.material) + '.' : mine.crowned ? 'The line gets a king.' : 'The engine would play it too.' };
  return { title, text: bestSan ? 'The engine prefers ' + bestSan + ', but the difference is small.' : '' };
}
