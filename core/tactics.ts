// Combinations in Frisian draughts: forced lines of offers and captures. The finder is written in Rust (folder tactics,
// from the project frisian-gpu) and runs in the page as WebAssembly. It knows no engine score: it counts with a rough one.
import { Position, Move } from './rules';
import { hubPos, moveFromHub } from './analysis';
import wasm from './tactics.wasm';

export interface Tactic {
  line: Move[];        // starts with the offer
  wins: boolean;       // the opponent is left without a move
  gain: number;        // how many winning chances (0..100) the rough score sees in it, compared with the position now
  complete: boolean;   // every defence was followed to its end
  finished: boolean;   // the line ends where nobody has to capture
  exchange: boolean;   // an ordinary exchange, not a combination: shown on request only
  pieces: number;      // won by the line, below 0 when it costs pieces
  kings: [number, number]; // kings more than now at its end: own ones and the opponent's
}

interface Finder { memory: WebAssembly.Memory; buffer(): number; find(len: number, nodes: number): number }
const NODES = 6000; // for each move
const WON = 10000; // scores beyond this are won games
/**
 * Lines that gain less than this are left out. Of 6300 positions from lidraughts games the finder has something in every
 * fourth; below this limit half of its moves were not the best ones for Scan (depth 14), above it one in eight.
 */
const LEAST = 5;
const EXCHANGE = 4; // a line of so many moves of both sides that costs both equally many pieces is an exchange, however good it is
let finder: Finder | undefined, loading: Promise<void> | undefined;

export function load(): Promise<void> {
  return loading || (loading = WebAssembly.instantiate(wasm as BufferSource, {}).then(r => { finder = r.instance.exports as any; }));
}

/** What the line brings, in a sentence. */
export function describe(t: Tactic, name: string, other: string): string {
  const n = Math.abs(t.pieces), some = n === 1 ? 'a piece' : n + ' pieces', king = t.kings[0] > 0;
  if (t.wins) return name + ' wins the game.';
  if (!t.finished) return 'The line goes on; the finder did not follow it to its end.';
  if (t.exchange && !t.pieces && !t.kings[0]) return t.kings[1] > 0 ? `An even exchange, but ${other} gets a king.` : 'An even exchange.';
  const also = t.kings[1] > 0 ? ' ' + other + ' gets a king too.' : '';
  if (t.pieces > 0) return `${name} wins ${some}${king ? ' and gets a king' : ''}.` + also;
  if (t.pieces < 0) return `${name} gives up ${some} for ${king ? 'a king' : 'a better position'}.` + also;
  return (king ? `${name} gets a king; both sides lose equally many pieces.` : `Both sides lose equally many pieces; the gain for ${name} is the position.`) + also;
}

/** The kings that have made moves in a row, in Hub notation. */
function kingMoves(p: Position): string {
  const k = p.km, out: string[] = [];
  if (k.w && k.wp) out.push('W' + k.wp + '=' + k.w);
  if (k.b && k.bp) out.push('B' + k.bp + '=' + k.b);
  return out.join(' ');
}
const chance = (score: number) => 100 / (1 + Math.exp(-score / 100));

const count = (p: Position, cell: string) => p.board.filter(c => c === cell).length;

/**
 * The combinations and exchanges of the side to move, after load(): one line for each move that forces a capture, the
 * best first by the rough score. That order means little among exchanges (Scan agrees with 6 of 10 pairs), so the box
 * lets the engine sort them. Empty if there is nothing worth showing, or if that side has to capture now.
 */
export function findTactics(p: Position, nodes = NODES): Tactic[] {
  if (!finder || !p.variant.frisian) return [];
  const question = new TextEncoder().encode(hubPos(p) + '|' + kingMoves(p));
  let text: string;
  try {
    const at = finder.buffer(); // the first call can make the memory grow, which replaces memory.buffer: always read that afterwards
    new Uint8Array(finder.memory.buffer, at).set(question);
    const n = finder.find(question.length, nodes);
    text = new TextDecoder().decode(new Uint8Array(finder.memory.buffer, at, n));
  } catch (e) { finder = loading = undefined; load(); console.log('tactics finder stopped', e); return []; }
  const out = text ? text.split('\n').map(t => read(p, t)).filter((t): t is Tactic => !!t && (t.wins || t.exchange || t.gain >= LEAST)) : [];
  return out.sort((a, b) => +b.wins - +a.wins || b.gain - a.gain);
}

function read(p: Position, text: string): Tactic | undefined {
  const [score, before, complete, moves] = text.split('|'), line: Move[] = [];
  let at = p;
  for (const t of moves.split(' ')) { const m = moveFromHub(at, t); if (!m) { console.error('tactics finder: ' + t + ' is no move in ' + at.fen()); return; } line.push(m); at = at.play(m); }
  const me = p.turn, opp = me === 'w' ? 'b' : 'w', kings = (q: Position, c: string) => count(q, c.toUpperCase()), all = (q: Position, c: string) => count(q, c) + kings(q, c);
  const t: Tactic = {
    line, wins: +score > WON, gain: chance(+score) - chance(+before), complete: complete === '1', finished: !at.legalMoves().some(m => m.captured.length), exchange: false,
    pieces: all(at, me) - all(p, me) + all(p, opp) - all(at, opp), kings: [kings(at, me) - kings(p, me), kings(at, opp) - kings(p, opp)],
  };
  const even = !t.pieces && !t.kings[0] && !t.kings[1];
  t.exchange = !t.wins && t.finished && t.pieces >= 0 && ((even && line.length <= EXCHANGE) || t.gain < LEAST);
  return t;
}
