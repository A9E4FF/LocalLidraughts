// Frisian against International draughts: each side moves by its own rules.
import { VARIANTS, Position, VERSUS_REMOVED } from '../core/rules';
import { parsePdn, writePdn } from '../core/pdn';

let bad = 0; const check = (name: string, ok: boolean, info?: any) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
const { versusw, versusb } = VARIANTS;
const moves = (v: typeof versusw, fen: string) => Position.fromFen(v, fen).legalMoves().map(m => m.from + (m.captured.length ? 'x' : '-') + m.to).sort().join(' ');
const men = (p: Position, c: 'w' | 'b') => p.board.filter(x => x === c).length;

const a = Position.initial(versusw), b = Position.initial(versusb);
check('the Frisian side starts with fewer men', men(a, 'w') === 20 - VERSUS_REMOVED.length && men(a, 'b') === 20 && men(b, 'b') === 20 - VERSUS_REMOVED.length && men(b, 'w') === 20, [a.fen(), b.fen()]);
check('along a row only for the Frisian side', moves(versusw, 'W:W28:B29,3') === '28x30' && moves(versusb, 'W:W28:B29,3') === '28-22 28-23', [moves(versusw, 'W:W28:B29,3'), moves(versusb, 'W:W28:B29,3')]);
check('the international side takes the most pieces, a man like a king', moves(versusb, 'W:W28:BK23,32,41') === '28x46', moves(versusb, 'W:W28:BK23,32,41'));
check('the Frisian side takes the most value, a king over one man', moves(versusw, 'W:W28:BK23,32') === '28x19', moves(versusw, 'W:W28:BK23,32'));
{ // three king moves in a row are the limit of the Frisian side only
  let p = Position.fromFen(versusw, 'W:WK47,50:BK7,2');
  for (const san of ['47-41', '7-1', '41-47', '1-7', '47-41', '7-1']) p = p.play(p.findSan(san)!);
  const own = p.legalMoves().filter(m => m.from === 41 && !m.captured.length).length, other = p.play(p.findSan('50-44')!).legalMoves().filter(m => m.from === 1).length;
  check('a fourth king move is only for the international side', !own && other > 0, [own, other, p.fen()]);
}
for (const v of [versusw, versusb]) {
  const g = parsePdn(`[Variant "${v === versusw ? 'Frisian vs International' : 'International vs Frisian'}"]\n\n1. ${v === versusw ? '33-28' : '31-26'} *`), again = parsePdn(writePdn(g));
  check(v.key + ': written and read again', g.variant === v && again.variant === v && writePdn(again) === writePdn(g) && g.root.children.length === 1, writePdn(g));
}
process.exit(bad ? 1 : 0);
