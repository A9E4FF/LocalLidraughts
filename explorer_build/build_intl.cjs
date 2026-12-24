// Reads a PDN stream on stdin, builds a move-prefix opening tree and writes shards to the out dir.
const fs = require('fs'), path = require('path');
const OUT = process.argv[2], MAXPLY = +(process.argv[3] || 30), CAP = 25e6;
const child = new Int32Array(CAP).fill(-1), next = new Int32Array(CAP).fill(-1), mv = new Uint16Array(CAP);
const SUM = new Float32Array(CAP), CNT = new Int32Array(CAP), tops = new Map(), recs = [];
const N = new Int32Array(CAP), W = new Int32Array(CAP), D = new Int32Array(CAP), B = new Int32Array(CAP);
let nodes = 1; const dict = new Map(), names = ['']; let games = 0, skipped = 0;
const mid = s => { let i = dict.get(s); if (i === undefined) { i = names.length; names.push(s); dict.set(s, i); } return i; };
const MV = /(\d+(?:[-x]\d+)+)/g;
const validMove = t => { const p = t.split(/[-x]/); if (p.length < 2) return false; for (const x of p) { const v = +x; if (v < 1 || v > 50) return false; } return p[0] !== p[1]; };
const tag = (head, k) => { const m = head.match(new RegExp('\\[' + k + '\\s+"([^"]*)"')); return m ? m[1] : ''; };
function addGame(head, body, start, end) {
  if (/\[(FEN|SetUp)\s+"/.test(head)) { skipped++; return; }
  const m = head.match(/\[Result\s+"([^"]*)"/); const r = m ? m[1] : '*';
  let res = 0; // 1 white, 2 draw, 3 black
  if (r === '1-0' || r === '2-0') res = 1; else if (r === '0-1' || r === '0-2') res = 3; else if (r === '1-1' || r === '1/2-1/2' || r === '0-0') res = 2;
  body = body.replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(?:\.\.)?/g, ' ');
  const we = +tag(head, 'WhiteElo') || 0, be = +tag(head, 'BlackElo') || 0, avg = we && be ? (we + be) / 2 : 0;
  let rec = null;
  let node = 0, ply = 0, t;
  MV.lastIndex = 0;
  while ((t = MV.exec(body)) && ply < MAXPLY) {
    if (!validMove(t[1])) continue;
    const id = mid(t[1]); let c = child[node];
    while (c >= 0 && mv[c] !== id) c = next[c];
    if (c < 0) { if (nodes >= CAP || (nodes > CAP * 0.9 && ply > 14)) break; c = nodes++; mv[c] = id; next[c] = child[node]; child[node] = c; }
    N[c]++; if (res === 1) W[c]++; else if (res === 2) D[c]++; else if (res === 3) B[c]++;
    if (avg) { SUM[c] += avg; CNT[c]++; }
    if (ply < 20 && avg) { // keep the 3 highest rated games per early position
      let l = tops.get(c); if (!l) tops.set(c, l = []);
      if (l.length < 3 || avg > l[l.length - 1][0]) {
        if (!rec) rec = { w: tag(head, 'White'), b: tag(head, 'Black'), we, be, r: res, y: (tag(head, 'Date').match(/^\d{4}/) || [''])[0], o: start, n: end - start };
        l.push([avg, rec]); l.sort((a, b) => b[0] - a[0]); if (l.length > 3) l.pop();
      }
    }
    node = c; ply++;
  }
  games++;
}
let buf = '', head = '', body = '', inBody = false, pos = 0, gstart = 0, hstart = 0;
function line(l, at) {
  if (l.charCodeAt(0) === 91) { // '['
    if (inBody) { addGame(head, body, gstart, at); head = ''; body = ''; inBody = false; }
    if (!head) gstart = at;
    head += l + '\n';
  } else if (l.trim()) { inBody = true; body += l + ' '; }
}
process.stdin.setEncoding('latin1');
process.stdin.on('data', d => { buf += d; let i, s = 0; while ((i = buf.indexOf('\n', s)) >= 0) { line(buf.slice(s, i), pos + s); s = i + 1; } pos += s; buf = buf.slice(s); if (games % 50000 === 0 && games) process.stderr.write('games ' + games + ' nodes ' + nodes + '\n'); });
process.stdin.on('end', () => {
  if (inBody) addGame(head, body, gstart, pos + buf.length);
  console.error('parsed', games, 'nodes', nodes);
  fs.mkdirSync(OUT, { recursive: true });
  const shards = new Map(); let kept = 0;
  const minN = ply => (ply < 8 ? 1 : ply < 16 ? 3 : 5);
  (function walk(node, p, arr) { // p = array of move names
    const kids = []; for (let c = child[node]; c >= 0; c = next[c]) if (N[c] >= minN(p.length + 1)) kids.push(c);
    if (!kids.length) return;
    kids.sort((a, b) => N[b] - N[a]);
    const key = p.join(' '); const sh = p.length < 2 ? 'root' : p[0] + '_' + p[1];
    if (!shards.has(sh)) shards.set(sh, {});
    shards.get(sh)[key] = kids.map(c => [names[mv[c]], N[c], W[c], D[c], B[c], CNT[c] ? Math.round(SUM[c] / CNT[c]) : 0]); kept++;
    { const t = tops.get(node); if (t) shards.get(sh)['T:' + key] = t.map(x => [x[1].w, x[1].we, x[1].b, x[1].be, x[1].r, x[1].y, x[1].o, x[1].n]); }
    for (const c of kids) { p.push(names[mv[c]]); walk(c, p); p.pop(); }
  })(0, []);
  let total = 0;
  for (const [k, v] of shards) { const s = JSON.stringify(v); total += s.length; fs.writeFileSync(path.join(OUT, k + '.json'), s); }
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ games, positions: kept, maxPly: MAXPLY, variant: 'standard', built: new Date().toISOString() }));
  console.error('wrote', shards.size, 'shards', total, 'bytes; positions', kept);
});
