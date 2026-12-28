import { WorkerOpts, Work } from './types';
import { readKingMoves } from 'draughtsground/fen';
import { decomposeUci, isFrisian } from 'draughtsground/util';

const EVAL_REGEX = new RegExp(''
  + /^info depth=(\d+) (?:mean-depth=\S+ )?/.source
  + /score=(\S+) nodes=(\d+) /.source
  + /(?:time=(\S+) )?(?:nps=\S+ )?/.source
  + /pv=\"?([0-9\-xXK\s]+)\"?/.source);

const fieldXMap = [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5];
const fieldYMap = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10];

function scanPieces(fen: string): string[] {
  const pieces: string[] = new Array<string>(50);
  const fenParts: string[] = fen.split(':');
  for (let i = 0; i < fenParts.length; i++) {
    if (fenParts[i].length > 1) {
      const color = fenParts[i].slice(0, 1);
      if (color === 'W' || color === 'B') {
        const fenPieces: string[] = fenParts[i].slice(1).split(',');
        for (let k = 0; k < fenPieces.length; k++) {
          const p = fenPieces[k].slice(0, 1);
          if (p === 'K') {
            pieces[parseInt(fenPieces[k].slice(1)) - 1] = color;
          } else if (p !== "G" && p !== "P") {
            pieces[parseInt(fenPieces[k]) - 1] = color.toLowerCase();
          }
        }
      }
    }
  }
  return pieces;
}

function scanFen(fen: string, variant?: string): string {
  let result = fen.slice(0, 1);
  const pieces = scanPieces(fen);
  const size = variant && /^(brazilian|russian|pool|artamonov|frisian8)$/i.test(variant) ? 32 : 50;
  for (let i = 0; i < size; i++)
    result += pieces[i] !== undefined ? pieces[i] : 'e'
  return result;
}

function scanHash(hashSize: number) {
  return Math.floor(Math.log(hashSize * 1024 * 1024 / 16) / Math.log(2));
}

export function parseVariant(variant: string): string {
  let result = variant.toLowerCase();
  if (result === "standard" || result === "fromposition")
    return "normal";
  else if (result === "breakthrough")
    return "bt";
  else if (result === "antidraughts")
    return "losing";
  else if (result === "frysk")
    return "frisian";
  return result;
}

export default class Protocol {
  private work: Work | null = null;
  private curEval: Tree.ClientEval | null = null;
  private expectedPvs = 1;
  private stopped: DeferPromise.Deferred<void> | null;
  private curHashSize: number;
  private frisianVariant: boolean;
  private uciCache: any;
  private greeted = false; // the engine has listed its parameters
  private pending: Work | null = null; // search asked for before that
  private nativeMultiPv = false; // the engine has a multi-pv parameter
  private multi: { w: Work; roots: any[]; i: number; depth: number; results: any[]; last: any; nodes: number; t0: number } | null = null;

  public engineName: string | undefined;

  constructor(private send: (cmd: string) => void, private opts: WorkerOpts) {
    this.uciCache = {};

    const scanVariant = parseVariant(opts.variant);
    this.frisianVariant = isFrisian(scanVariant);

    this.stopped = defer<void>();
    this.stopped.resolve();

    // get engine name/version
    this.send('hub');

    if (opts.ipc) {
      // desktop engine: only set the variant and the engine's own parameters
      this.send('set-param name=variant value=' + (opts.engineVariant || scanVariant));
      const ps = opts.params || {};
      Object.keys(ps).forEach(k => this.send('set-param name=' + k + ' value=' + ps[k]));
    } else {
    // tt is initialized by a call to init, so should be initialized first (default to 64 mb)
    const newHashSize = this.opts.hashSize ? (this.opts.hashSize() as number) : 64;
    this.send('set-param name=tt-size value=' + scanHash(newHashSize));
    this.curHashSize = newHashSize;

    this.send('set-param name=variant value=' + scanVariant);

    // bitbases are disabled by default, not supported for all variants
    switch (scanVariant) {
      case "normal":
      case "frisian":
      case "losing":
        this.send('set-param name=bb-size value=3');
        break;
      case "bt":
        this.send('set-param name=bb-size value=4');
        break;
    }
    }

    // prepare for analysis
    this.send('init');

  }

  received(text: string) {
    text = String(text);
    if (this.multi) { this.receivedMulti(text); if (!text.startsWith('id name=')) return; }
    if (/^param name="?multi-pv"?\s/.test(text)) this.nativeMultiPv = true;
    if (!this.greeted && /^(wait|ready)\b/.test(text)) {
      this.greeted = true;
      if (this.pending) { const w = this.pending; this.pending = null; this.start(w); }
      return;
    }
    if (text.startsWith('id name=')) {
      const nameText = text.substring(8).replace('version=', '');
      this.engineName = nameText.substring(0, nameText.indexOf('author=')).trim();
    } else if (text.startsWith('done')) {
      if (!this.stopped) this.stopped = defer<void>();
      this.stopped.resolve();
      if (this.work && this.curEval) this.work.emit(this.curEval);
      return;
    }
    if (!this.work) return;

    let matches = text.match(EVAL_REGEX);
    if (!matches) return;

    let depth = parseInt(matches[1]),
        ev = Math.round(parseFloat(matches[2]) * 100),
        nodes = parseInt(matches[3]),
        elapsedMs: number = parseFloat(matches[4]) * 1000 || 0,
        multiPv = parseInt((text.match(/ multi-pv=(\d+)/) || [])[1]) || 1,
        win: number | undefined = undefined;

    const moves = this.toUciMoves(matches[5].split(' '), this.work);

    if (Math.abs(ev) > 9000) {
      const ply = ev > 0 ? (10000 - ev) : -(10000 + ev);
      win = Math.round((ply + ply % 2) / 2);
    } else if (Math.abs(ev) > 8000) {
      const ply = ev > 0 ? (9000 - ev) : -(9000 + ev);
      win = Math.round((ply + ply % 2) / 2);
    }
    
    // Track max pv index to determine when pv prints are done.
    if (this.expectedPvs < multiPv) this.expectedPvs = multiPv;

    // with several lines the later ones can be one depth behind: the whole block is checked below
    if (this.expectedPvs === 1 && depth < this.opts.minDepth) return;

    const pivot = this.work.threatMode ? 0 : 1;
    if (this.work.ply % 2 === pivot) {
      if (win) win = -win;
      else ev = -ev;
    }

    let pvData = {
      moves,
      cp: win ? undefined : ev,
      win: win ? win : undefined,
      depth,
    };

    if (multiPv === 1) {
      this.curEval = {
        fen: this.work.currentFen,
        maxDepth: this.work.maxDepth,
        depth,
        knps: elapsedMs ? nodes / elapsedMs : 0,
        nodes,
        cp: win ? undefined : ev,
        win: win ? win : undefined,
        pvs: [pvData],
        millis: elapsedMs
      };
      if (this.expectedPvs > 1) (this.curEval as any).ranked = true; // the engine's order counts: lines can have different depths
    } else if (this.curEval) {
      this.curEval.pvs.push(pvData);
      this.curEval.depth = Math.min(this.curEval.depth, depth);
    }

    if (multiPv === this.expectedPvs && this.curEval && this.curEval.depth >= this.opts.minDepth) {
      this.work.emit(this.curEval);
    }
  }

  start(w: Work) {
    if (this.opts.ipc && !this.greeted) { // not known yet whether the engine can report several lines
      this.pending = w;
      this.stopped = null;
      return;
    }
    this.work = w;
    this.curEval = null;
    this.stopped = null;
    this.expectedPvs = 1;
    if (this.opts.threads) this.send('set-param name=threads value=' + this.opts.threads());
    if (this.opts.hashSize) {
      const newHashSize = (this.opts.hashSize() as number);
      if (newHashSize != this.curHashSize) {
        this.send('set-param name=tt-size value=' + scanHash(newHashSize));
        this.send('init');
        this.curHashSize = newHashSize;
      }
    }
    if (this.nativeMultiPv) this.send('set-param name=multi-pv value=' + (this.work.threatMode ? 1 : this.work.multiPv));

    const full = (window as any).ldHubPos && (window as any).ldHubPos(this.work.initialFen); // the boards and positions this code does not know
    let command = `pos pos=${full || scanFen(this.work.initialFen, this.opts.variant)}`;

    if (this.frisianVariant || this.opts.variant.startsWith('versus')) {
      const kingMoves = readKingMoves(this.work.initialFen)
      if ((kingMoves?.black.key && kingMoves?.black.count) || (kingMoves?.white.key && kingMoves?.white.count)) {
        let wolf = ''
        if (kingMoves.white.key && kingMoves.white.count) {
          wolf += `W${kingMoves.white.key}=${kingMoves.white.count}`
        }
        if (kingMoves.black.key && kingMoves.black.count) {
          if (wolf) wolf += ' '
          wolf += `B${kingMoves.black.key}=${kingMoves.black.count}`
        }
        command += ` wolf="${wolf}"`
      }
    }

    let moves: string[] | null = (window as any).ldHubMoves ? (window as any).ldHubMoves(this.work.initialFen, this.work.moves) : null;
    if (!moves) moves = this.work.moves.map(m => {
      const parts = decomposeUci(m)
      if (parts.length > 2) return parts.join('x')
      return parts[0] + '-' + parts[parts.length - 1]
    });
    if (moves.length) {
      command += ` moves="${moves.join(' ')}"`
    }

    if (this.opts.ipc && this.work.multiPv > 1 && !this.work.threatMode && (window as any).ldRootMoves) {
      const roots = (window as any).ldRootMoves(this.work.currentFen);
      if (this.nativeMultiPv) {
        this.expectedPvs = Math.max(1, Math.min(this.work.multiPv, roots ? roots.length : 1));
      } else if (roots && roots.length > 1) {
        this.multi = { w: this.work, roots, i: 0, depth: 0, results: [], last: null, nodes: 0, t0: Date.now() };
        this.nextMulti();
        return;
      }
    }

    this.send(command);

    if (this.work.maxDepth >= 99)
      this.send('level infinite');
    else {
      this.send('level move-time=90');
      this.send('level depth=' + this.work.maxDepth);
    }
    this.send('go analyze');

  }

  // Scan move notation (32-28, 28x19, 23x32x28) to lidraughts uci path form (captures: every landing square)
  private toUciMoves(tokens: string[], work: Work): string[] {
    const self = this;
    const walkLine = (pieces: string[], king: boolean, srcF: number, dstF: number, forbiddenDsts?: number[], eyesF?: number, eyesStraight?: boolean): number | undefined => {
      const srcY = fieldYMap[srcF], srcX = fieldXMap[srcF];
      const dstY = fieldYMap[dstF], dstX = fieldXMap[dstF];
      const up = dstY > srcY;
      const right = dstX > srcX || (dstX == srcX && srcY % 2 == 0)
      const vertical = self.frisianVariant && dstY !== srcY && dstX === srcX && Math.abs(dstY - srcY) % 2 === 0;
      const horizontal = self.frisianVariant && dstX !== srcX && dstY === srcY;
      let walker = eyesF ? dstF : srcF, steps = 0, touchedDst = false;
      while ((king || steps < 1) && (steps === 0 || eyesF !== undefined || (walker !== dstF && !touchedDst))) {

        const walkerY = fieldYMap[walker];
        if (up) {
          walker += 5;
          if (vertical) walker += 5;
          else if (right) walker += walkerY % 2 == 1 ? 1 : 0;
          else walker += walkerY % 2 == 0 ? -1 : 0;
        } else if (horizontal) {
          if (right) {
            if (fieldXMap[walker] < 5) walker += 1
            else return undefined;
          } else {
            if (fieldXMap[walker] > 1) walker -= 1
            else return undefined;
          }
        } else {
          walker -= 5;
          if (vertical) walker -= 5;
          else if (right) walker += walkerY % 2 == 1 ? 1 : 0;
          else walker += walkerY % 2 == 0 ? -1 : 0;
        }

        if (walker < 0 || walker > 49) return undefined;
        if (!(horizontal || vertical) && Math.abs(fieldYMap[walker] - walkerY) !== 1) return undefined;

        if (pieces[walker]) {
          if (walker !== dstF)
            return undefined;
          if (eyesF === undefined)
            touchedDst = true;
          steps = 0;
        } else {
          steps++;
        }

        if (eyesF !== undefined) {
          if (eyesStraight) {
            if (eyesF === walker) return walker; // eyesStraight: destination square only in current capture direction
          } else if ((!forbiddenDsts || !forbiddenDsts.includes(walker)) && walkLine(pieces, king, walker, eyesF) !== undefined) {
            return walker; // !eyesStraight: current capture direction or perpendicular
          }
        }
      }
      return (walker === dstF || touchedDst) ? srcF : undefined;
    }

    const tryCaptures = (pieces: string[], capts: number[], cur: number, dest: number): number[] => {
      const p = pieces[cur], king = (p === 'W' || p === 'B');
      for (let i = 0; i < capts.length; i++) {
        const capt = capts[i];
        if (walkLine(pieces, king, cur, capt) !== undefined) {
          for (let k = 0; k < capts.length; k++) {
            const captNext = i !== k ? capts[k] : (capts.length === 1 ? dest : -1);
            if (captNext !== -1) {
              const pivots: number[] = [];
              let pivot: number | undefined;
              do
              {
                pivot = walkLine(pieces, king, cur, capt, pivots, captNext, i === k && capts.length === 1);
                if (pivot !== undefined) {
                  const newCapts = capts.slice();
                  newCapts.splice(i, 1);
                  const newPieces = pieces.slice();
                  newPieces[capt] = 'x';
                  newPieces[pivot] = p;
                  newPieces[cur] = '';
                  const sequence = [pivot].concat(tryCaptures(newPieces, newCapts, pivot, dest));
                  if (sequence.length == capts.length) return sequence;
                  pivots.push(pivot);
                }
              } while (pivot !== undefined);
            }
          }
        }
      }
      return [];
    }

    let moveNr = 0;
    const moves = tokens.map(m => {
      moveNr++;
      const takes = m.indexOf('x');
      if (takes != -1) {
        const cached = work && self.uciCache[work.currentFen + moveNr + m];
        if (cached) return cached;
        const fields = m.split('x').map(f => parseInt(f) - 1);
        const orig = fields[0], dest = fields[1];
        let uci: string[] = [(orig + 1).toString()];
        if (fields.length > 3 && moveNr === 1) { // full uci information is only relevant for the first move
          //captures can appear in any order, so try until we find a line that captures everything
          // (the search below only knows the 10x10 board: on the others the app's own rules give the squares)
          const own: number[] | null = /^(brazilian|russian|dameo|altai|turkish|artamonov|versus[wb]|frisian\d+)$/.test(self.opts.variant) && (window as any).ldCapturePath ? (window as any).ldCapturePath(work!.currentFen, m) : null;
          const sequence = own ? own.map(s => s - 1) : tryCaptures(scanPieces(work!.currentFen), fields.slice(2), orig, dest);
          if (sequence) uci = uci.concat(sequence.map(m => (m + 1).toString()));
        } else uci.push((dest + 1).toString());
        const result =  uci.join('x');
        if (work) self.uciCache[work.currentFen + moveNr + m] = result;
        return result;
      } else return m;
    });

    return moves;
  }

  // ---- several lines: engines without MultiPV (Scan) search every root move on its own ----
  private static passes = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40, 99];

  private nextMulti() {
    const m = this.multi!;
    if (!m.depth || m.i >= m.roots.length) {
      // start the next deeper pass
      const cur = m.depth;
      const next = Protocol.passes.find(d => d > cur);
      if (!next || (m.w.maxDepth < 99 && cur >= m.w.maxDepth)) { this.multi = null; this.stopped = defer<void>(); this.stopped.resolve(); return; }
      m.depth = m.w.maxDepth < 99 ? Math.min(next, m.w.maxDepth) : next; m.i = 0;
    }
    const r = m.roots[m.i];
    if (r.terminal) { this.multiResult(m, r, { score: -10000, pv: [] }); m.i++; this.nextMulti(); return; }
    m.last = null;
    this.stopped = null;
    this.send(r.pos);
    if (m.depth >= 99) this.send('level infinite'); else { this.send('level move-time=90'); this.send('level depth=' + Math.max(1, m.depth - 1)); }
    this.send('go analyze');
  }

  private multiResult(m: NonNullable<Protocol['multi']>, r: any, info: any) {
    // info.score is from the point of view of the side to move after the root move
    let ev = -info.score;
    const rootMoves = this.toUciMoves([r.move].concat(info.pv || []), m.w);
    const idx = m.results.findIndex(x => x.root === r);
    const res = { root: r, ev, moves: rootMoves, depth: m.depth };
    if (idx >= 0) m.results[idx] = res; else m.results.push(res);
    const w = m.w;
    const pivot = 1;
    const pvs = m.results.slice().sort((a, b) => b.ev - a.ev).slice(0, w.multiPv).map(x => {
      let e = x.ev, win: number | undefined;
      const base = Math.abs(e) > 9000 ? 10000 : Math.abs(e) > 8000 ? 9000 : 0; // same win ranges as for a single line
      if (base) {
        const plies = base - Math.abs(e) + 1; // the root move itself is one more ply
        win = Math.max(1, Math.round((plies + plies % 2) / 2)) * (e > 0 ? 1 : -1);
      }
      if (w.ply % 2 === pivot) { if (win) win = -win; else e = -e; }
      return { moves: x.moves, cp: win ? undefined : e, win: win ? win : undefined, depth: x.depth };
    });
    const first = pvs[0];
    this.curEval = {
      fen: w.currentFen, maxDepth: w.maxDepth, depth: Math.min.apply(null, pvs.map(p => p.depth)),
      knps: 0, nodes: m.nodes, cp: first.cp, win: first.win, pvs, millis: Date.now() - m.t0
    } as any;
    if (this.curEval!.depth >= this.opts.minDepth) w.emit(this.curEval!);
  }

  private receivedMulti(text: string) {
    const m = this.multi;
    if (!m) return;
    if (text.startsWith('done')) {
      if (m.last) this.multiResult(m, m.roots[m.i], m.last);
      m.i++;
      this.nextMulti();
      return;
    }
    const matches = text.match(EVAL_REGEX);
    if (!matches) return;
    m.last = { score: Math.round(parseFloat(matches[2]) * 100), pv: matches[5].split(' ').filter(x => x) };
    m.nodes += 0;
  }

  stop(): Promise<void> {
    if (this.pending) { // nothing was sent to the engine yet
      this.pending = null;
      this.stopped = defer<void>(); this.stopped.resolve();
      return this.stopped.promise;
    }
    if (this.multi) {
      // a root move search may be running: stop it, its "done" is swallowed
      this.multi = null; this.work = null;
      this.stopped = defer<void>(); this.send('stop');
      return this.stopped.promise;
    }
    if (!this.stopped) {
      this.work = null;
      this.stopped = defer<void>();
      this.send('stop');
    }
    return this.stopped.promise;
  }

  isComputing(): boolean {
    return !this.stopped;
  }
};

function defer<A>(): DeferPromise.Deferred<A> {
  const deferred: Partial<DeferPromise.Deferred<A>> = {}
  deferred.promise = new Promise<A>(function (resolve, reject) {
    deferred.resolve = resolve
    deferred.reject = reject
  })
  return deferred as DeferPromise.Deferred<A>;
}
