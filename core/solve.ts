// "Solve" (Lidraughts Frisian, 10x10 with at most 4 pieces a side): is the position won, lost or drawn with best play?
// The answer comes from an outside program (solve10, a proof-number search on databases of 5 pieces, see app/solve.js),
// which is asked one thing at a time: can this side win? It says yes (with a checked proof), no (checked too) or neither.
import { Position, Move, Color } from './rules';

export const MOST = 4; // pieces of one side

export type Answer = 'win' | 'no' | 'unknown';
/**
 * One run of the solver. `best`: the position after its move (a winning one, or one that holds), as a FEN. The first solver
 * had no such line: then `moves` counts, its numbers for the moves of the position, pn 0: wins, dn 0: cannot be won.
 */
export interface Run { answer: Answer; moves: { from: number; to: number; pn: number; dn: number }[]; best?: string; error?: string }
export type Ask = (attacker: Color, pos: Position) => Promise<Run>;

export type Verdict = 'w' | 'b' | 'draw' | 'hard';
/** `cannot`: on a verdict "hard", the side for which it is settled that it cannot win. */
export interface Solved { verdict: Verdict; best?: Move; cannot?: Color; error?: string }

const count = (p: Position, c: Color) => p.board.filter(x => !!x && x.toLowerCase()[0] === c).length;

export function solvable(p: Position): boolean {
  const w = count(p, 'w'), b = count(p, 'b');
  return p.variant.key === 'frisian' && w > 0 && b > 0 && w <= MOST && b <= MOST && p.legalMoves().length > 0;
}

/** The same pieces and side to move, whatever the kings have done before. */
const same = (a: Position, b: Position) => a.turn === b.turn && a.board.every((c, i) => c === b.board[i]);

const other = (c: Color): Color => c === 'w' ? 'b' : 'w';

/**
 * The value of the position, and a first move that keeps it. The side to move is asked about first, so that for its win or
 * for a draw little more is needed. `stopped` is asked between the runs; `moveTime` is what the search for the move may
 * take on top, in ms.
 */
export async function solve(pos: Position, ask: Ask, told: (what: string) => void, stopped: () => boolean, moveTime = 60000): Promise<Solved | undefined> {
  const me = pos.turn, him = other(me), name = (c: Color) => c === 'w' ? 'White' : 'Black';
  const runs: Partial<Record<Color, Run>> = {};
  for (const c of [me, him]) {
    told('Can ' + name(c) + ' win?');
    const r = runs[c] = await ask(c, pos);
    if (stopped()) return;
    if (r.error) return { verdict: 'hard', error: r.error };
    if (r.answer === 'win') break;
  }
  const mine = runs[me]!, his = runs[him];
  if (mine.answer === 'win') { told('Looking for the winning move'); return finish(me, await move(me, mine, 'win')); }
  if (his && his.answer === 'win') return finish(him); // every move loses
  if (mine.answer === 'no' && his && his.answer === 'no') { told('Looking for a move that holds the draw'); return finish('draw', await move(him, his, 'no')); }
  return { verdict: 'hard', cannot: mine.answer === 'no' ? me : his && his.answer === 'no' ? him : undefined };

  function finish(verdict: Verdict, best?: Move): Solved | undefined { return stopped() ? undefined : { verdict, best }; }

  /** A move after which the answer to "can `attacker` win?" is `wanted`. */
  async function move(attacker: Color, run: Run, wanted: 'win' | 'no'): Promise<Move | undefined> {
    const legal = pos.legalMoves(), end = Date.now() + moveTime;
    if (legal.length === 1) return legal[0];
    // the solver names its move by the position after it, as two captures may share their first and last square
    const told = run.best && legal.find(m => same(pos.play(m), Position.fromFen(pos.variant, run.best!)));
    if (told) return told;
    // the solver tells a move by its first and last square only, which two ways of capturing may share
    const said = (m: Move) => legal.filter(x => x.from === m.from && x.to === m.to).length === 1 ? run.moves.find(x => x.from === m.from && x.to === m.to) : undefined;
    const good = (m: Move) => { const s = said(m); return !!s && (wanted === 'win' ? s.pn === 0 : s.dn === 0); };
    const ended = (m: Move) => !pos.play(m).legalMoves().length;
    const won = legal.find(m => wanted === 'win' && (ended(m) || good(m)));
    if (won) return won; // a proof of a win never rests on a repetition, so it holds for the move on its own too
    // else every candidate is put to the solver, those that it marked first: its numbers for a draw may rest on the way
    // that led there, and a position that the databases know is not listed at all
    for (const m of legal.slice().sort((a, b) => Number(good(b)) - Number(good(a)))) {
      if (Date.now() > end || stopped()) return;
      if (ended(m)) continue; // the side to move has won: not a draw
      const r = await ask(attacker, pos.play(m));
      if (r.error) return;
      if (r.answer === wanted) return m;
    }
    return;
  }
}

/** A line of best play for the winner, as far as it is known. */
export interface Line {
  none?: number;     // there is no win within so many half-moves
  plies?: number;    // the length of the line
  shortest?: boolean;
  moves: Move[];
  complete?: boolean;
}

/** One printed line of "shortest" or "solve10-line": "NONE 9", "SHORTEST 31", "MOVE 37-32 FEN", "END". */
export function readLine(line: Line, from: Position, text: string): void {
  let m: RegExpMatchArray | null;
  if ((m = text.match(/^NONE (\d+)/))) line.none = +m[1];
  else if ((m = text.match(/^SHORTEST (\d+)/))) { line.plies = +m[1]; line.shortest = true; }
  else if ((m = text.match(/^MOVE \S+ (\S+)/))) {
    const at = line.moves.reduce((p, x) => p.play(x), from), after = Position.fromFen(at.variant, m[1]);
    const move = at.legalMoves().find(x => same(at.play(x), after));
    if (move) line.moves.push(move);
  } else if (text.trim() === 'END') {
    const at = line.moves.reduce((p, x) => p.play(x), from);
    if (!line.moves.length || at.legalMoves().length) return; // a move was not understood
    line.complete = true; line.plies = line.moves.length;
  }
}

/** What solve10 has printed, and what that means. Anything but a checked answer is "unknown". */
export function readRun(out: string): Run {
  const lines = out.split(/\r?\n/).map(x => x.trim()), moves: Run['moves'] = [];
  const search = lines.find(x => x.indexOf('search ') === 0);
  if (search) for (const m of search.matchAll(/ (\d+)-(\d+):(\d+)\/(\d+)/g)) moves.push({ from: +m[1], to: +m[2], pn: +m[3], dn: +m[4] });
  const answer: Answer = lines.some(x => x.indexOf('PROVEN') === 0) ? 'win' : lines.indexOf('HELD') >= 0 ? 'no' : 'unknown';
  const best = lines.map(x => x.match(/^BEST \S+ (\S+)$/)).find(x => !!x);
  return { answer, moves, best: best && answer !== 'unknown' ? best[1] : undefined };
}
