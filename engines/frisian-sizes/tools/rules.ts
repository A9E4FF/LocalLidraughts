// Compares `frisian8 positions N SEED DEPTH`, or the same of another board's program (standard input), with the rules of the app.
// Build: esbuild tools/rules.ts --bundle --platform=node --alias:app=PATH/source/core
import { Position, VARIANTS, VariantKey, Cell } from 'app/rules';
import { hubPos } from 'app/analysis';
const key = process.argv[2] as VariantKey, v = VARIANTS[key];
function perft(p: Position, d: number): number {
  const seen = new Set<string>(); let n = 0;
  for (const m of p.legalMoves()) {
    const k = p.moveKey(m); if (seen.has(k)) continue; seen.add(k);
    n += d > 1 ? perft(p.play(m), d - 1) : 1;
  }
  return n;
}
let bad = 0, all = 0, nodes = 0, slowest = 0;
for (const line of require('fs').readFileSync(0, 'utf8').trim().split('\n')) {
  // the mixed game: a fifth field names the Frisian side
  const [t, wolf, d, n, side] = line.split('|'), p = new Position(side ? VARIANTS[('versus' + side) as VariantKey] : v);
  p.turn = t[0] === 'W' ? 'w' : 'b';
  for (let i = 1; i < t.length; i++) p.board[i] = (t[i] === 'e' ? '' : t[i]) as Cell;
  for (const w of wolf.split(' ').filter(Boolean)) { const [sq, c] = w.slice(1).split('=').map(Number); if (w[0] === 'W') { p.km.w = c; p.km.wp = sq; } else { p.km.b = c; p.km.bp = sq; } }
  const t0 = Date.now(), got = perft(p, +d);
  slowest = Math.max(slowest, Date.now() - t0);
  all++; nodes += got;
  if (hubPos(p) !== t) { bad++; console.log('text', t, hubPos(p)); }
  if (got !== +n && bad++ < 50) console.log(t, wolf, p.fen(), 'app', got, 'engine', n);
}
console.log(key, all, 'positions', nodes, 'nodes', bad, 'different; slowest', slowest, 'ms');
process.exit(bad ? 1 : 0);
