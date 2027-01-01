// The endgame databases against the rules of the app: the value of a random position must follow from the values
// of its moves. That checks the numbering of positions, the reading of the files and the move generators together.
//   EGDB=folder with frisian8/ and frisian/  (without it only a few fixed positions are tried, if there are files)
import assert from 'assert';
import { Position, VARIANTS, Cell } from '../core/rules';
import { database } from '../core/egdb_main';
import { value, after, turned, drawLimit, table } from '../core/egdb';

const dir = process.env.EGDB;
if (!dir) console.log('endgame databases: not tried (set EGDB= to the folder with frisian8/ and frisian/)');
else for (const variant of ['frisian8', 'frisian'] as const) {
  const db = database(variant, [dir]), v = (VARIANTS as any)[variant];
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const N = +(process.env.N || 20000), MAX = +(process.env.PIECES || 5);
  let checked = 0, missing = 0, wrong = 0, limitOnly = 0, longest = 0;
  const examples: string[] = [];
  for (let t = 0; t < N; t++) {
    const p = new Position(v), squares = p.geo.squares, n = 2 + random(MAX - 1), sides = [1, 1];
    for (let i = 2; i < n; i++) sides[random(2)]++;
    sides.forEach((count, s) => {
      for (let i = 0; i < count; i++) {
        const king = random(3) === 0;
        let sq: number;
        do sq = 1 + random(squares); while (p.board[sq] || (!king && p.geo.row[sq] === (s ? v.size - 1 : 0)));
        p.board[sq] = (s ? (king ? 'B' : 'b') : king ? 'W' : 'w') as Cell;
      }
    });
    p.turn = random(2) ? 'w' : 'b';
    for (const [c, man, king] of [['w', 'w', 'W'], ['b', 'b', 'B']] as const) { // a king that has moved already
      const kings = p.board.map((x, i) => (x === king ? i : 0)).filter(i => i);
      if (kings.length && p.board.includes(man) && random(2)) { p.km[c] = 1 + random(3); p.km[c === 'w' ? 'wp' : 'bp'] = kings[random(kings.length)]; }
    }
    const moves = p.legalMoves();
    if (!moves.length || moves[0].captured.length) continue;
    const got = db.lookup(turned(p), squares);
    if (!got) { missing++; continue; }
    const values = moves.map(m => after(db, p, m, 0));
    if (values.some(x => !x)) { missing++; continue; }
    checked++;
    const limit = drawLimit(p);
    let r: number, d: number | null = null;
    const wins = values.filter(x => x!.r === 1), draws = values.filter(x => x!.r === 0);
    if (wins.length) { r = 1; if (wins.every(x => x!.d !== null)) d = Math.min(...wins.map(x => x!.d!)); }
    else if (draws.length) r = 0;
    else { r = -1; if (values.every(x => x!.d !== null)) d = Math.max(...values.map(x => x!.d!)); }
    if (got.d !== null) longest = Math.max(longest, got.d);
    // with the draw rule the database counts to the next capture, and the values of moves count the same way or one less
    if (got.r !== r) wrong++, examples.push(`${p.fen()} database ${got.r} moves ${r}`);
    else if (r && got.d !== null && d !== null && limit === Infinity && got.d !== d && !values.some((x, i) => drawLimit(p.play(moves[i])) !== Infinity)) wrong++, examples.push(`${p.fen()} database ${got.d} moves ${d}`);
    if (got.r !== r && limit !== Infinity) limitOnly++;
  }
  console.log(variant, `checked ${checked}, not in the database ${missing}, disagreeing ${wrong} (${limitOnly} with the draw rule), longest ${longest}`);
  if (examples.length) console.log(examples.slice(0, 8).join('\n'));
  if (variant === 'frisian8') assert.strictEqual(wrong, 0);
}
// a king and a king: only a capture at once decides
if (dir) {
  const t = table(database('frisian8', [dir]), 'frisian8', 'W:WK29:BK1', 0);
  if (!t.note) assert(t.value && t.value.r === 0 && t.moves.length > 0);
}
