// Lets a UCI draughts engine (Soberana for Brazilian, shashki for Russian draughts) be used where the app expects a Hub engine.
// spawnUci(cfg, options) returns an object shaped like a child process: Hub lines in, Hub lines out.
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const fs = require('fs');
const path = require('path');

const row = s => s >> 2, col = s => (s & 3) * 2 + (row(s) % 2 ? 0 : 1); // squares 0..31, 0 = b8
const square = (r, c) => (r < 0 || r > 7 || c < 0 || c > 7 || (r + c) % 2 === 0 ? -1 : r * 4 + (c >> 1));
const name = s => 'abcdefgh'[col(s)] + (8 - row(s));
const parse = t => square(8 - +t[1], t.charCodeAt(0) - 97);
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]]; // same order as the engine, so both name the same path
const white = p => p === 'w' || p === 'W', king = p => p === 'W' || p === 'B';

class Board {
  constructor(hub, russian = false) { this.russian = russian; this.turn = hub[0]; this.sq = hub.slice(1).split('').map(c => (c === 'e' ? '' : c)); }
  clone() { const b = Object.create(Board.prototype); b.russian = this.russian; b.turn = this.turn; b.sq = this.sq.slice(); return b; }
  fen() { // shashki reads only a1-h8
    const side = w => this.sq.map((p, i) => (p && white(p) === w ? (king(p) ? 'K' : '') + (this.russian ? name(i) : i + 1) : '')).filter(Boolean).join(',');
    return this.turn + ':W' + side(true) + ':B' + side(false);
  }
  /** why the engine cannot search this position, or '' */
  problem() {
    const count = w => this.sq.filter(p => p && white(p) === w).length;
    if (this.sq.some((p, i) => (p === 'w' && i < 4) || (p === 'b' && i > 27))) return 'a man stands on its last row';
    return count(true) > 12 || count(false) > 12 ? 'a side has more than 12 pieces' : '';
  }
  crowns(p, s) { return (p === 'w' && s < 4) || (p === 'b' && s > 27); }
  /** landing squares of a capture from..to that takes exactly the given pieces */
  path(from, to, caps) {
    const me = this.sq[from], occ = i => i !== from && this.sq[i] !== '';
    const walk = (s, left, k) => { // k: it moves as a king
      if (!left.length) return s === to ? [s] : null;
      for (const [dr, dc] of DIRS) {
        let r = row(s) + dr, c = col(s) + dc;
        if (k) while (square(r, c) >= 0 && !occ(square(r, c))) { r += dr; c += dc; }
        const v = square(r, c);
        if (v < 0 || !left.includes(v)) continue;
        const lands = [];
        for (r += dr, c += dc; square(r, c) >= 0 && !occ(square(r, c)); r += dr, c += dc) { lands.push(square(r, c)); if (!k) break; }
        for (const l of lands.sort((a, b) => a - b)) { const rest = walk(l, left.filter(x => x !== v), k || (this.russian && this.crowns(me, l))); if (rest) return [s].concat(rest); }
      }
      return null;
    };
    return walk(from, caps, king(me));
  }
  /** pieces taken along the given landing squares */
  taken(squares) {
    const out = [];
    for (let i = 1; i < squares.length; i++) {
      const dr = Math.sign(row(squares[i]) - row(squares[i - 1])), dc = Math.sign(col(squares[i]) - col(squares[i - 1]));
      for (let r = row(squares[i - 1]) + dr, c = col(squares[i - 1]) + dc, s; (s = square(r, c)) !== squares[i] && s >= 0; r += dr, c += dc)
        if (s !== squares[0] && this.sq[s]) out.push(s);
    }
    return out;
  }
  play(from, to, caps, squares = [to]) {
    let p = this.sq[from]; this.sq[from] = '';
    for (const c of caps) this.sq[c] = '';
    if (this.crowns(p, to) || (this.russian && squares.some(s => this.crowns(p, s)))) p = p.toUpperCase();
    this.sq[to] = p; this.turn = this.turn === 'W' ? 'B' : 'W';
  }
  /** "22-17" / "22x15x18" -> "c3-b4" / "c3xe5", and play it */
  fromHub(text) {
    const n = text.split(/[-x]/).map(x => +x - 1), caps = n.slice(2);
    const p = caps.length ? this.path(n[0], n[1], caps) || [n[0], n[1]] : [n[0], n[1]];
    this.play(n[0], n[1], caps, p.slice(1));
    return p.map(name).join(caps.length ? 'x' : '-');
  }
  toHub(text) {
    const s = text.split(/[-x:]/).map(parse), caps = /[x:]/.test(text) ? this.taken(s) : [];
    this.play(s[0], s[s.length - 1], caps, s.slice(1));
    return caps.length ? [s[0], s[s.length - 1], ...caps].map(x => x + 1).join('x') : s[0] + 1 + '-' + (s[s.length - 1] + 1);
  }
}

const RUSSIAN = /^shashki/i; // engines of Russian draughts, by the name they give
// shashki's score s stands for an expected result of 1/(1+e^(-s/100)). Divided by 160 it gives the same percentage in winPct (core/judge.ts); a man more is then about 2.
const RUSSIAN_UNIT = 160;
const UNIT = 250; // the engine's scores are large: 250 is a 50% chance to win by its author's measure
/** Hub score: normal scores close to men, forced wins as 100 - plies/100, endgame table wins as 90 - plies/100 */
function score(kind, v, unit = UNIT) {
  const sign = v < 0 ? -1 : 1, a = Math.abs(v);
  if (kind === 'mate') return sign * (100 - (2 * a - (v > 0 ? 1 : 0)) / 100);
  if (kind === 'win') return sign * (100 - a / 100); // counted in half-moves
  if (unit === UNIT && a > 20300) return sign * (90 - Math.max(1, 21000 - a) / 100);
  if (unit === UNIT && a > 19000) return sign * 85;
  return Math.max(-79, Math.min(79, v / unit));
}

function spawnUci(cfg, options) {
  const proc = spawn(cfg.exe, cfg.args || [], options), dir = path.dirname(cfg.exe);
  const out = new PassThrough(), hub = new EventEmitter();
  const say = l => out.write(l + '\n'), send = l => { if (proc.stdin.writable) proc.stdin.write(l + '\n'); };
  const names = { threads: 'Threads', 'multi-pv': 'MultiPV', hash: 'Hash' };
  let idName = 'UCI engine', start = null, root = null, moves = [], limit = '', maxTime = 0, timer = null, retried = false, busy = false, stopping = false, best = null, russian = false;
  proc.stdin.on('error', () => {}); // the engine has gone: 'exit' reports it
  const go = () => { busy = true; send('position fen ' + start.fen() + (moves.length ? ' moves ' + moves.join(' ') : '')); send('go' + limit); };

  const finish = () => {
    const move = best; best = null;
    if (move === 'none' && !retried && !stopping && moves.length) { // drawn by the rules in this game: analyse the bare position
      retried = true; start = root.clone(); moves = []; go(); return;
    }
    busy = false; clearTimeout(timer);
    say(move === 'none' ? 'done' : 'done move=' + root.clone().toHub(move));
  };
  const fromEngine = l => {
    if (l.startsWith('id name ')) { idName = l.slice(8).trim(); russian = RUSSIAN.test(idName); }
    else if (l === 'uciok') {
      const net = cfg.net || (russian ? ['champion5.bin'] : ['soberana.snn3', 'soberana-p2.snn5']).map(f => path.join(dir, f)).find(f => fs.existsSync(f));
      if (net) send('setoption name EvalFile value ' + net); // without it the engine uses its smaller built-in net
      const v = idName.match(/^(.*?)\s+([\d.]+)$/) || [0, idName, '?'];
      say('id name=' + v[1].replace(/\s+/g, '-') + ' version=' + v[2] + ' author=""');
      const v8 = russian ? 'russian' : 'brazilian';
      say(`param name=variant value=${v8} type=enum values="${v8}"`);
      say('param name=threads value=1 type=int min=1 max=256');
      say('param name=hash value=64 type=int min=1 max=65536');
      if (!russian) say('param name=multi-pv value=1 type=int min=1 max=32');
      say('wait');
    } else if (l === 'readyok') { if (best) finish(); else say('ready'); }
    else if (l.startsWith('info string error')) say('error message="' + l.slice(12).replace(/["\\]/g, '') + '"');
    else if (l.startsWith('info ') && l.includes(' pv ')) {
      const m = l.match(/ depth (\d+)(?: .*?multipv (\d+))? .*?score (cp|mate|win) (-?\d+) nodes (\d+) .*?nps (\d+) .*?time (\d+) pv (.*)$/);
      if (!m || !root) return;
      const b = root.clone(), pv = m[8].trim().split(/\s+/).map(t => b.toHub(t)).join(' ');
      say(`info depth=${m[1]} score=${score(m[3], +m[4], russian ? RUSSIAN_UNIT : UNIT).toFixed(2)} nodes=${m[5]} time=${(m[7] / 1000).toFixed(3)} nps=${(m[6] / 1e6).toFixed(1)} pv="${pv}"${m[2] ? ' multi-pv=' + m[2] : ''}`);
    } else if (l.startsWith('bestmove') && busy && !best) {
      // the engine sometimes prints this line twice: the answer to isready marks the end of the search
      best = l.split(/\s+/)[1];
      send('isready');
    }
  };
  const stop = () => { if (busy && !best) { stopping = true; send('stop'); } };
  const fromApp = l => {
    const arg = n => { const m = l.match(new RegExp('\\b' + n + '=("[^"]*"|\\S+)')); return m && m[1].replace(/"/g, ''); };
    const cmd = l.trim().split(/\s/)[0];
    if (cmd === 'hub') send('uci');
    else if (cmd === 'set-param') { if (names[arg('name')]) send(`setoption name ${names[arg('name')]} value ${arg('value')}`); }
    else if (cmd === 'init') send('isready');
    else if (cmd === 'new-game') send('ucinewgame');
    else if (cmd === 'pos') { start = new Board(arg('pos'), russian); root = start.clone(); moves = (arg('moves') || '').split(' ').filter(Boolean).map(m => root.fromHub(m)); limit = ''; maxTime = 0; }
    else if (cmd === 'level') { if (arg('depth')) limit += ' depth ' + arg('depth'); if (arg('move-time')) maxTime = arg('move-time') * 1000; if (arg('nodes')) limit += ' nodes ' + arg('nodes'); }
    else if (cmd === 'go') {
      const problem = russian && start.problem(); // it would go on with the position before
      if (problem) { say('error message="This position cannot be analysed: ' + problem + '"'); say('done'); return; }
      retried = false; stopping = false; go();
      if (maxTime) timer = setTimeout(stop, maxTime); // with "movetime" the engine gives up early when only one move is legal
    }
    else if (cmd === 'stop') stop();
    else if (cmd === 'quit') send('quit');
  };

  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { fromEngine(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); } });
  proc.on('exit', () => clearTimeout(timer));
  proc.on('spawn', () => hub.emit('spawn')); proc.on('error', e => hub.emit('error', e)); proc.on('exit', (...a) => hub.emit('exit', ...a));
  hub.stdout = out; hub.stderr = proc.stderr;
  hub.stdin = { get writable() { return proc.stdin.writable; }, write: t => String(t).split('\n').filter(Boolean).forEach(fromApp), end: () => proc.stdin.end() };
  hub.kill = () => proc.kill();
  return hub;
}
/** Start an engine: Hub engines directly, UCI engines through the bridge. */
function spawnEngine(cfg, options) {
  const uci = cfg.protocol === 'uci' || (!cfg.protocol && /^(soberana|shashki)/i.test(path.basename(cfg.exe.replace(/\\/g, '/'))));
  if (uci) return spawnUci(cfg, options);
  const proc = spawn(cfg.exe, cfg.args || ['hub'], options);
  if (proc.stdin) proc.stdin.on('error', () => {}); // the program has ended: 'exit' reports it
  return proc;
}
module.exports = { spawnEngine, spawnUci, Board, score };
