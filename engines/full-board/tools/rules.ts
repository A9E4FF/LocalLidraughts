// Compares `dameo positions N SEED DEPTH`, or the same of another game's program (standard input), with the rules of the app.
// Build: esbuild tools/rules.ts --bundle --platform=node --alias:app=PATH/source/core
import { Position, VARIANTS, Cell } from 'app/rules';
import { hubPos } from 'app/analysis';
const key = process.argv[2] as 'dameo' | 'altai' | 'turkish' | 'artamonov', v = VARIANTS[key];
function read(t: string): Position {
  const n = key === 'altai' ? 62 : v.shared ? 32 : 64, p = new Position(v);
  p.turn = t[0] === 'W' ? 'w' : 'b';
  for (let i = 1; i <= n; i++) p.board[i] = (t[i] === 'e' ? '' : t[i] === 'Y' ? 'w+' : t[i] === 'y' ? 'b+' : t[i]) as Cell;
  if (key === 'altai') {
    const b = (t.split(':')[1] || '0,0,0,0').split(',').map(Number);
    p.altai = { w: { jump: t[63] === 'j', at: b[0], back: b[1] }, b: { jump: t[64] === 'j', at: b[2], back: b[3] } };
  }
  if (v.shared) { const b = t.split(':')[1].split(',').map(Number); p.taken = { w: b[0], b: b[1], last: b[2], late: b[3] }; }
  return p;
}
function perft(p: Position, d: number): number {
  const seen = new Set<string>(); let n = 0;
  for (const m of p.legalMoves()) {
    const k = p.moveKey(m); if (seen.has(k)) continue; seen.add(k);
    n += d > 1 ? perft(p.play(m), d - 1) : 1;
  }
  return n;
}
let bad = 0, all = 0, nodes = 0;
for (const line of require('fs').readFileSync(0, 'utf8').trim().split('\n')) {
  const [t, d, n] = line.split('|'), p = read(t), got = perft(p, +d);
  all++; nodes += got;
  if (process.env.HUB && hubPos(p) !== t) { bad++; console.log('text', t, hubPos(p)); }
  if (got !== +n && bad++ < 5) {
    console.log(t, p.fen(), 'app', got, 'engine', n);
    console.log(p.legalMoves().map(m => p.moveKey(m)).sort().join(' '));
  }
}
console.log(key, all, 'positions', nodes, 'nodes', bad, 'different');
process.exit(bad ? 1 : 0);
