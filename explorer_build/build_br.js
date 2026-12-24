// Usage: npm run build-brazilian, then: node dist/build_br.cjs games.pdn OUTDIR
import fs from 'fs';
import { parsePdn } from '../core/pdn';
const src = process.argv[2], out = process.argv[3];
const buf = fs.readFileSync(src); const text = buf.toString('latin1'); // 1 char = 1 byte, offsets stay valid
const norm = fen => { // "W:W21,22:B1,2[:...]" -> "W:W1,2:B..." with sorted squares
  const p = fen.split(':'); const side = (s) => { const c = s[0]; const sq = s.slice(1).split(',').filter(Boolean).sort((a, b) => parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, ''))); return c + sq.join(','); };
  return p[0] + ':' + side(p[1]) + ':' + side(p[2]);
};
const START = norm('W:W21,22,23,24,25,26,27,28,29,30,31,32:B1,2,3,4,5,6,7,8,9,10,11,12');
const tag = (h, k) => { const m = h.match(new RegExp('\\[' + k + '\\s+"([^"]*)"')); return m ? m[1] : ''; };
const re = /^\[Event /gm; const starts = []; let m; while ((m = re.exec(text))) starts.push(m.index); starts.push(text.length);
const MAXPLY = 60;
const roots = new Map(); let games = 0, broken = 0;
const mk = () => ({ c: new Map(), n: 0, w: 0, d: 0, b: 0, sum: 0, cnt: 0, top: [] });
for (let i = 0; i < starts.length - 1; i++) {
  const g = text.slice(starts[i], starts[i + 1]); const bi = g.search(/\n\n/);
  const head = g.slice(0, bi);
  const fen = tag(head, 'FEN'); const key = fen ? norm(fen) : START;
  const r = tag(head, 'Result'); const res = r === '2-0' || r === '1-0' ? 1 : r === '0-2' || r === '0-1' ? 3 : r === '1-1' ? 2 : 0;
  const we = +tag(head, 'WhiteElo') || 0, be = +tag(head, 'BlackElo') || 0, avg = we && be ? (we + be) / 2 : 0;
  const rec = { w: tag(head, 'White'), b: tag(head, 'Black'), we, be, r: res, y: (tag(head, 'Date').match(/^\d{4}/) || [''])[0], o: starts[i], n: starts[i + 1] - starts[i] };
  if (!roots.has(key)) roots.set(key, mk());
  const problems = [];
  const game = parsePdn(g, problems); if (problems.length) broken++;
  let node = roots.get(key), ply = 0;
  // moves go in under the names the app itself gives them, so a lookup always matches
  for (let gn = game.root; gn.children[0] && ply < MAXPLY; ) {
    gn = gn.children[0]; const mvn = gn.san;
    let c = node.c.get(mvn); if (!c) node.c.set(mvn, c = mk());
    c.n++; if (res === 1) c.w++; else if (res === 2) c.d++; else if (res === 3) c.b++;
    if (avg) { c.sum += avg; c.cnt++; c.top.push([avg, rec]); if (c.top.length > 6) { c.top.sort((a, b) => b[0] - a[0]); c.top.length = 3; } }
    node = c; ply++;
  }
  games++;
}
const outObj = {}; let positions = 0;
const minN = p => (p < 10 ? 1 : 2);
for (const [key, root] of roots) {
  const tbl = {};
  (function walk(node, path) {
    const kids = [...node.c.entries()].filter(([, c]) => c.n >= minN(path.length + 1)).sort((a, b) => b[1].n - a[1].n);
    if (!kids.length) return;
    const k = path.join(' ');
    tbl[k] = kids.map(([mv, c]) => [mv, c.n, c.w, c.d, c.b, c.cnt ? Math.round(c.sum / c.cnt) : 0]); positions++;
    if (node.top.length && path.length <= 40) { node.top.sort((a, b) => b[0] - a[0]); tbl['T:' + k] = node.top.slice(0, 3).map(x => [x[1].w, x[1].we, x[1].b, x[1].be, x[1].r, x[1].y, x[1].o, x[1].n]); }
    for (const [mv, c] of kids) { path.push(mv); walk(c, path); path.pop(); }
  })(root, []);
  if (Object.keys(tbl).length) outObj[key] = tbl;
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(out + '/data.json', JSON.stringify(outObj));
fs.writeFileSync(out + '/meta.json', JSON.stringify({ games, starts: roots.size, positions, variant: 'brazilian', built: new Date().toISOString() }));
console.log({ games, broken, starts: roots.size, positions, start: START });
