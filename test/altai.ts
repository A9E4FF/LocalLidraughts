// Altai draughts: one position for every rule in the user's text "ALTAI SHATRA.txt", in the order of that text.
import { Position, VARIANTS, colorOf } from '../core/rules';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
const at = (fen: string) => Position.fromFen(VARIANTS.altai, fen);
/** The moves from one field (or all), as text. */
const moves = (p: Position, from = 0) => p.legalMoves().filter(m => !from || m.from === from).map(m => p.san(m)).sort().join(' ');
const go = (p: Position, ...sans: string[]) => sans.reduce((q, s) => { const m = q.findSan(s); assert(!!m && q.san(m) === s, s + ' in ' + q.fen() + ': ' + moves(q)); return q.play(m!); }, p);
const same = (got: string, want: string, m: string) => assert(got === want.split(' ').sort().join(' '), m + ': ' + got);
const range = (from: number, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => from + '-' + (a + i));

const start = Position.initial(VARIANTS.altai);
for (const c of ['w', 'b'] as const) assert(start.board.filter(x => x === c).length === 23 && start.board.filter(x => x === c + '+').length === 1, '23 shatras and a biy');
assert(start.turn === 'w' && at(start.fen()).fen() === start.fen(), 'White starts');
// from the start: 19 steps of the front row, 7 fields each for the biy's first jump and for the reserve
assert(start.legalMoves().length === 19 + 7 + 7, 'opening moves ' + start.legalMoves().length);

// shatra: forward, diagonally forward, sideways
same(moves(at('W:W41,Y53:BY10'), 41), '41-33 41-34 41-35 41-40 41-42', 'white shatra');
same(moves(at('B:W53,Y48:B20,Y10'), 20), '20-26 20-27 20-28 20-19 20-21', 'black shatra');
let p = go(at('W:W41,39,Y53:BY10'), '41-42', '10-14');
same(moves(p, 42), '42-34 42-35 42-36 42-43', 'not back sideways at once');
assert(moves(at(p.fen()), 42) === moves(p, 42), 'this is kept in the FEN');
assert(moves(go(p, '39-32', '14-10'), 42).includes('42-41'), 'back sideways after a move with another piece');

// biy: first jump, one field after that
same(moves(at('W:W46-52,Y53:BY10'), 53), range(53, 32, 45).join(' ') + ' 53-54 53-55 53-56', 'first jump of the biy');
p = go(at('W:W39,Y53:BY10,11'), '53-54', '11-18', '54-53', '18-25');
same(moves(p, 53), '53-48 53-49 53-50 53-54 53-55 53-56', 'no jump once the biy has moved');
assert(moves(at('B:WY53:B11-17,Y10'), 10).split(' ').length === 14 + 3, 'first jump for Black: 18-31 and the fortress');
same(moves(at('W:W39,Y42:B34,Y10,11')), '42x26 42-35 42-36 42-41 42-43 42-48 42-49 42-50', 'a biy that does not capture has to move itself');

// batyr: any distance, promotion
assert(moves(at('W:WK32,Y53:BY10'), 32).split(' ').length === 6 + 3 + 2 + 3 + 2, 'batyr on 32: ' + moves(at('W:WK32,Y53:BY10'), 32));
p = go(at('W:W5,Y53:BY24'), '5-2'); assert(p.board[2] === 'W', 'White is crowned on 1-3');
p = go(at('B:WY32:B58,Y10'), '58-61'); assert(p.board[61] === 'B', 'Black is crowned on 60-62');
assert(go(at('W:W8,Y53:BY24'), '8-5').board[5] === 'w', 'no batyr on 4-6');

// captures
same(moves(at('W:W28,Y53:B21,Y17,34,40'), 28), '28x14', 'forwards');
same(moves(at('W:W34,Y53:B41,Y10'), 34), '34x48', 'backwards');
same(moves(at('W:WK46,Y53:B28,Y9')), '46x22 46x16', 'a batyr takes from afar and chooses where to land');
same(moves(at('W:W33,37,Y53:B27,29,Y10')), '33x21 37x21', 'capturing is compulsory, any chain may be chosen');
same(moves(at('W:W39,38,Y53:B32,18,30,Y10')), '39x11 38x22', 'a shorter chain may be chosen, but it has to be finished');
p = go(at('W:W40,Y53:B33,19,Y17'), '40x12'); assert(!p.board[33] && !p.board[19], 'taken pieces leave the board');
p = at('W:WK25,Y53:B27,Y17,41'); assert(p.legalMoves().every(m => new Set(m.captured).size === m.captured.length), 'no piece is taken twice');
same(moves(at('W:W14,Y53:B10,Y50,4')), '14x8 53x44', 'both captures, nothing else');
p = go(at('W:W21,Y53:B14,8,Y50'), '21x5'); assert(!p.board[14] && !p.board[8], 'a series through the gate');
same(moves(at('W:W21,Y53:B14,8,Y18')), '21x10 21x5', 'a series may be stopped at the gate');
same(moves(at('W:W10,Y53:B14,Y18')), ['10x21', '10-7', '10-8', '10-9', ...range(53, 32, 52), '53-54', '53-55', '53-56'].join(' '), 'a capture from the gate may be declined');
same(moves(at('W:W9,Y53:B5,2,Y24')), '9x3', 'crowned on 1, on to 3');
p = go(at('W:W8,Y53:B5,3,Y24'), '8x2'); assert(p.board[2] === 'W', 'crowned by a capture');
p = at('W:W9,Y53:B5,2,6,Y24'); const crowned = p.legalMoves().find(m => m.captured.length > 1);
assert(!!crowned && crowned.path[0] === 1 && crowned.path[1] === 3 && p.play(crowned).board[9] === 'W', 'goes on capturing as a batyr: ' + moves(p));
p = go(at('W:W34,Y53:BY27,14,11'), '34x20'); assert(!p.legalMoves().length && p.result() === '1-0', 'taking the biy ends the game, also in the middle of a series');
assert(at('B:W30,24,23,37,38,29,17,15,43,45,Y53:BY31').result() === '1-0', 'no move left loses');

// reserve
same(moves(at('W:W56,58,Y36:BY10'), 56), range(56, 32, 52).filter(m => m !== '56-36').join(' '), 'the lowest number comes first');
assert(!moves(at('W:W56,58,Y36:BY10'), 58), 'the others wait');
assert(moves(at('B:WY53:B3,7,Y20'), 7).split(' ').length === 20 && !moves(at('B:WY53:B3,7,Y20'), 3), 'Black starts with the highest number');
same(moves(at('W:W5,Y53:BY10'), 5), '5-1 5-2 5-3 5-4 5-6 ' + range(5, 11, 31).join(' '), 'out of the other fortress to the first three rows');
assert(moves(at('B:WY32:BK58,Y10'), 58).includes('58-45'), 'also a batyr');
same(moves(at('W:W5,38,Y53:B30,Y10')), '38x22', 'a compulsory capture comes first');
same(moves(at('W:W62,Y48:BY10'), 48), '48-40 48-41 48-42 48-47 48-49', 'the biy cannot go to its gate while there is a reserve');
assert(moves(at('W:WY48:BY10'), 48).includes('48-53'), 'without a reserve it can');
assert(!moves(at('W:W62,K42,Y32:B49,Y17')).includes('x'), 'nor can a batyr capture into it');
same(moves(at('W:WK42,Y32:B49,Y17')), '42x53 42x55 42x58 42x61', 'without a reserve it can');
same(moves(at('W:W40,Y32:B48,Y10'), 40), '40-33 40-34 40-39 40-41', 'a shatra does not capture into its own gate');

// random games: the pieces, the turn and the FEN stay consistent
let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const ends: Record<string, number> = {}; let positions = 0;
for (let i = 0; i < 300; i++) {
  let q = start, n = 0;
  for (; n < 400; n++) {
    const l = q.legalMoves(); if (!l.length) break;
    positions++;
    const keys = new Map<string, string>();
    for (const m of l) {
      const next = q.play(m), k = q.moveKey(m);
      assert(keys.get(k) === undefined || keys.get(k) === next.fen(), 'one key, one position ' + q.fen());
      keys.set(k, next.fen());
      const back = q.findSan(q.san(m)); assert(!!back && q.moveKey(back) === k, 'text of a move ' + q.san(m) + ' in ' + q.fen());
      assert(!next.board.some((c, s) => c === 'w' && s <= 3 || c === 'b' && s >= 60) && next.board.filter(c => c).length === q.board.filter(c => c).length - m.captured.length, 'pieces ' + q.san(m));
    }
    assert(at(q.fen()).fen() === q.fen() && moves(at(q.fen())) === moves(q), 'FEN ' + q.fen());
    q = q.play(l[Math.floor(rnd() * l.length)]);
  }
  const e = n === 400 ? 'long' : !q.board.some(c => c.length > 1 && colorOf(c) === q.turn) ? 'biy taken' : 'no moves'; ends[e] = (ends[e] || 0) + 1;
}
console.log('altai ok', positions, 'positions', JSON.stringify(ends));
