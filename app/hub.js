// Hub protocol (version 2) client, used by Scan, rún and other Hub engines.
// Plain CommonJS with no Electron dependency so it can be tested with node alone.
const { spawnEngine } = require('./ucibridge');
const path = require('path');

/** Split a Hub line into { cmd, args } where values may be double-quoted. */
function parseLine(line) {
  const m = line.trim().match(/^(\S+)\s*(.*)$/);
  if (!m) return null;
  const args = {};
  const re = /([\w-]+)(?:=("(?:[^"\\]|\\.)*"|\S*))?/g;
  let a;
  while ((a = re.exec(m[2]))) {
    let v = a[2] === undefined ? '' : a[2];
    if (v[0] === '"') v = v.slice(1, -1).replace(/\\(.)/g, '$1');
    args[a[1]] = v;
  }
  return { cmd: m[1], args };
}

const q = v => (/[\s="]/.test(v) || v === '' ? '"' + String(v).replace(/(["\\])/g, '\\$1') + '"' : v);

class HubEngine {
  /** cfg: { exe, cwd?, params?: {name: value}, args?: string[] } */
  constructor(cfg) {
    this.cfg = cfg;
    this.proc = null;
    this.waiters = [];      // pending line waiters
    this.current = null;    // running search { resolve, onInfo }
    this.id = {};           // id line of the engine
    this.params = {};       // declared parameters
    this.buf = '';
    this.log = [];
    this.alive = false;
  }

  _send(line) { this.log.push('> ' + line); if (this.proc && this.proc.stdin.writable) this.proc.stdin.write(line + '\n'); }

  _onData(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      if (line.trim()) this._onLine(line);
    }
  }

  _onLine(line) {
    this.log.push('< ' + line);
    if (this.log.length > 400) this.log.splice(0, 200);
    const msg = parseLine(line);
    if (!msg) return;
    if (this.handshake) { this.handshake(msg); return; }
    for (let i = 0; i < this.waiters.length; i++) {
      const w = this.waiters[i];
      if (w.test(msg)) { this.waiters.splice(i, 1); w.resolve(msg); return; }
    }
    if (msg.cmd === 'info' && this.current && this.current.onInfo) this.current.onInfo(this._info(msg.args));
    else if (msg.cmd === 'done' && this.current) { const c = this.current; this.current = null; c.resolve({ move: msg.args.move || null, ponder: msg.args.ponder || null }); }
    else if (msg.cmd === 'error' && this.current) { const c = this.current; this.current = null; c.reject(new Error(msg.args.message || 'engine error')); }
  }

  _info(a) {
    const info = { depth: a.depth ? +a.depth : undefined, meanDepth: a['mean-depth'] ? +a['mean-depth'] : undefined, nodes: a.nodes ? +a.nodes : undefined, time: a.time ? +a.time : undefined, nps: a.nps ? +a.nps : undefined };
    if (a.score !== undefined) { const s = parseFloat(a.score); if (!isNaN(s)) info.score = s; else info.rawScore = a.score; }
    if (a['multi-pv']) info.rank = +a['multi-pv'];
    if (a.pv) info.pv = a.pv.split(/\s+/).filter(Boolean);
    return info;
  }

  _wait(test, ms, what) {
    return new Promise((resolve, reject) => {
      const t = ms ? setTimeout(() => reject(new Error('Timeout waiting for ' + what)), ms) : null;
      this.waiters.push({ test, resolve: m => { if (t) clearTimeout(t); resolve(m); } });
    });
  }

  async start() {
    const cwd = this.cfg.cwd || path.dirname(this.cfg.exe);
    this.proc = spawnEngine(this.cfg, { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.alive = true;
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', d => this._onData(d));
    this.proc.stderr.on('data', d => this.log.push('! ' + d.toString().trim()));
    const failed = new Promise((_, rej) => {
      this.proc.on('error', e => { this.alive = false; rej(e); });
      this.proc.on('exit', code => {
        this.alive = false;
        const c = this.current; this.current = null;
        if (c) c.reject(new Error('Engine exited (code ' + code + ')'));
        rej(new Error('Engine exited (code ' + code + ')'));
      });
    });
    failed.catch(() => {});
    const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
    const hello = deferred(), ready = deferred();
    // lines arrive in bursts, so handshake lines are handled synchronously instead of through waiters
    this.handshake = msg => {
      if (msg.cmd === 'id') this.id = msg.args;
      else if (msg.cmd === 'param') this.params[msg.args.name] = msg.args;
      else if (msg.cmd === 'wait') hello.resolve();
      else if (msg.cmd === 'ready') { this.handshake = null; ready.resolve(); }
    };
    const timeout = (ms, what) => new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout waiting for ' + what)), ms).unref());
    const collect = (async () => {
      this._send('hub');
      await Promise.race([hello.promise, timeout(15000, 'engine handshake')]);
      for (const [k, v] of Object.entries(this.cfg.params || {})) this._send('set-param name=' + k + ' value=' + q(String(v)));
      // cfg.most: upper limits for numbers the engine declares, such as the size of its tables
      for (const [k, max] of Object.entries(this.cfg.most || {})) {
        const have = +((this.cfg.params || {})[k] ?? (this.params[k] || {}).value);
        if (this.params[k] && have > max) this._send('set-param name=' + k + ' value=' + max);
      }
      this._send('init');
      await Promise.race([ready.promise, timeout(60000, 'engine init (ready)')]);
    })();
    await Promise.race([collect, failed]);
    return this;
  }

  /**
   * Run one search. req: { pos, moves?: string[], depth?, movetime?, infinite?, multipv?, think? }
   * think = choose a move for a game: depth and movetime both count, and the engine may use its opening book.
   * Resolves with { move, ponder } when the engine reports "done".
   */
  search(req, onInfo) {
    // searches are queued: a new one starts only after the previous one has finished
    this._queue = (this._queue || Promise.resolve()).catch(() => {}).then(() => this._search(req, onInfo));
    return this._queue;
  }

  async _search(req, onInfo) {
    if (!this.alive) throw new Error('Engine is not running');
    if (this.current) await this.stop();
    return new Promise((resolve, reject) => {
      this.current = { resolve, reject, onInfo };
      this._send('pos pos=' + req.pos + (req.moves && req.moves.length ? ' moves=' + q(req.moves.join(' ')) : ''));
      if (req.think) this._send('level' + (req.depth ? ' depth=' + req.depth : '') + ' move-time=' + (req.movetime || 1));
      else if (req.infinite) this._send('level infinite');
      else if (req.depth) this._send('level depth=' + req.depth);
      else if (req.movetime) this._send('level move-time=' + req.movetime);
      else this._send('level move-time=1');
      if (this.hasMultiPv) this._send('set-param name=multi-pv value=' + (req.multipv || 1));
      this._send(req.think ? 'go think' : 'go analyze');
    });
  }

  /** Ask the running search to stop and wait for its "done". */
  stop() {
    const c = this.current;
    if (!c) return Promise.resolve();
    return new Promise(resolve => {
      const orig = c.resolve;
      c.resolve = r => { orig(r); resolve(); };
      const origRej = c.reject;
      c.reject = e => { origRej(e); resolve(); };
      this._send('stop');
    });
  }

  /** Can the engine report several best moves itself? */
  get hasMultiPv() { return !!this.params['multi-pv']; }

  newGame() { if (this.alive && !this.current) this._send('new-game'); }

  quit() {
    if (!this.proc) return;
    try { this._send('quit'); } catch (e) { /* ignore */ }
    const p = this.proc;
    setTimeout(() => { try { p.kill(); } catch (e) { /* ignore */ } }, 500);
    this.alive = false;
  }
}

module.exports = { HubEngine, parseLine };
