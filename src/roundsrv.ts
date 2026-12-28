// Stand-in for the lidraughts server of a running game: the game screen (ui/round) talks to it as if it were the web socket.
// The rules, clocks and thinking times are in core/play.ts; the engine answers through the Electron main process.
import { PlayGame, Kept, Setup, searchLimit, thinkingTime } from '../core/play';
import { Position, Move, Color, VARIANTS, VariantKey, colorOf, hasKingRule } from '../core/rules';
import { artamonovFen } from '../core/artamonov';
import { Game } from '../core/tree';
import { hubPos, hubMove, moveFromHub } from '../core/analysis';
import { getLook } from './look';
import { Balance, drawPosition } from './book';
import { META, coordSystem, fenOf, k2, uciOf, idOf, startPly } from './treejson';

declare const window: any;
const name = (c: Color) => (c === 'w' ? 'white' : 'black');
const IDS = { started: 20, aborted: 25, mate: 30, resign: 31, draw: 34, outoftime: 35 };
const KEY = 'ld.play', PAUSE = 220; // ms between the steps of a capture of several pieces

export const keptGame = (): Kept | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
export const keepGame = (g: PlayGame) => localStorage.setItem(KEY, JSON.stringify(g.keep()));
export const fullFen = (v: VariantKey, fen: string) => Position.fromFen(VARIANTS[v], fen).fen();
export const timeControl = (s: Setup) => (s.clock ? s.clock.initial + '+' + s.clock.increment : '-');

/** The board in the middle of a capture: pieces already taken stay as shadows until the move is complete, as on lidraughts. */
export function ghostFen(p: Position, m: Move, steps: number): string {
  const out: Record<string, [number, string][]> = { w: [], b: [] }, taken = m.captured.slice(0, steps), at = m.path[steps - 1];
  p.board.forEach((c, s) => {
    if (!c || s === m.from || s === at) return; // `at`: in Turkish draughts the way can lead over a square where a piece was taken
    const king = c === 'W' || c === 'B';
    out[colorOf(c)].push([s, taken.includes(s) ? (king ? 'P' : 'G') : king ? 'K' : c.length > 1 ? 'Y' : '']);
  });
  const me = p.board[m.from], crowned = (!!p.variant.russian || !!p.variant.shared || p.variant.full === 'altai') && p.crowns({ ...m, to: at, path: m.path.slice(0, steps) });
  out[colorOf(me)].push([at, me === 'W' || me === 'B' || crowned ? 'K' : me.length > 1 ? 'Y' : '']);
  const list = (c: string) => out[c].sort((a, b) => a[0] - b[0]).map(([s, k]) => k + s).join(',');
  return p.turn.toUpperCase() + ':W' + list('w') + ':B' + list('b') + (p.variant.shared ? artamonovFen(p.taken) : '') + ':H0:F1';
}

export interface Hooks {
  receive(type: string, data: any): void;
  problem(text: string): Promise<boolean>; // the engine failed; true = try again
  choose(title: string, text: string, options: string[]): Promise<number>; // the user picks one
  restart(): void;                         // load the page again with the kept game
}

export class RoundServer {
  private turnStart = performance.now();
  private turn = 0;             // changes whenever a running engine answer has become useless
  replaced = false;             // another game has been stored: this one must not be written over it
  private taken: number[] = []; // squares the user has captured to so far in this move
  private readonly me: Color;
  private readonly ply0: number;
  constructor(readonly game: PlayGame, private hooks: Hooks) {
    this.me = game.setup.color; this.ply0 = startPly(game.start.fen());
    window.addEventListener('beforeunload', () => this.save(true));
  }
  begin() { this.turnStart = performance.now(); this.engineTurn(); }

  // ---- what the game screen is told ----
  private elapsed() { return performance.now() - this.turnStart; }
  private left() { const t = { ...this.game.left }; if (this.game.clockRuns) t[this.game.turn] = Math.max(0, t[this.game.turn] - this.elapsed()); return t; }
  private clock() { if (!this.game.setup.clock) return undefined; const t = this.left(); return { white: t.w / 1000, black: t.b / 1000 }; }
  private status() { return { id: IDS[this.game.status], name: this.game.status }; }
  private winner() { return this.game.winner && name(this.game.winner); }
  private get ply() { return this.ply0 + this.game.plies; }
  private candidates(): Move[] {
    const from = this.taken[0], way = this.taken.slice(1);
    return this.game.pos.legalMoves().filter(m => !this.taken.length || (m.from === from && way.every((s, i) => m.path[i] === s) && (way.length < 1 || m.captured.length > 0)));
  }
  /** Squares the user can go to now, and how many pieces are still to be taken. */
  private options() {
    const done = Math.max(0, this.taken.length - 1), dests: Record<string, string> = {}; let captLen = 0;
    if (this.game.playing) for (const m of this.candidates()) {
      if (m.path.length <= done) continue; // a capture that could have been stopped here
      const from = k2(done ? m.path[done - 1] : m.from), to = k2(m.path[done]), have = dests[from] || '';
      if (!(have.match(/../g) || []).includes(to)) dests[from] = have + to;
      captLen = Math.max(captLen, m.captured.length - done);
    }
    return { dests, captLen: captLen || undefined };
  }
  data(): any {
    const g = this.game, s = g.setup, v = g.start.variant, meta = META[v.key], look = getLook(), you = name(this.me), engine = name(this.me === 'w' ? 'b' : 'w'), o = this.options();
    const player = (color: string, ai: number | null, n: string) => ({ id: color, name: n, color, ai, onGame: true, isGone: false, version: 0, spectator: false });
    const steps = g.positions.map((p, i) => ({ ply: this.ply0 + i, fen: fenOf(p), san: i ? g.positions[i - 1].san(g.moves[i - 1]) : '', uci: i ? uciOf(g.moves[i - 1]) : '' }));
    return {
      game: { id: 'play', variant: { key: v.key, name: meta.name, short: meta.short, gameType: meta.gameType, board: { key: meta.board, size: meta.dims } }, speed: s.clock ? 'blitz' : 'unlimited', perf: 'blitz', rated: false, source: 'ai',
        initialFen: fenOf(g.start), fen: fenOf(g.pos), player: name(g.turn), turns: this.ply, startedAtTurn: this.ply0, status: this.status(), winner: this.winner(), threefold: g.threefold },
      player: player(you, null, 'You'), opponent: player(engine, s.depth, s.engineName + ', depth ' + s.depth),
      takebackable: true, moretimeable: true,
      clock: s.clock ? { running: g.clockRuns, initial: s.clock.initial, increment: s.clock.increment, ...this.clock(), emerg: 30, moretime: 15 } : undefined,
      steps, possibleMoves: g.playing && g.turn === this.me ? o.dests : undefined, captureLength: o.captLen,
      pref: { animationDuration: 250, blindfold: false, clockBar: true, clockSound: true, clockTenths: 1, confirmResign: true, coords: look.coords, coordSystem: coordSystem(v.key, look.notation), destination: true, enablePremove: true, highlight: true, is3d: false,
        keyboardMove: false, moveEvent: 2, replay: 2, draughtsResult: false, showCaptured: true, showKingMoves: true, submitMove: false, resizeHandle: 2 },
      url: { socket: '', round: '' },
    };
  }

  // ---- what the game screen says ----
  send = (type: string, d?: any) => {
    const g = this.game;
    switch (type) {
      case 'move': return this.userMove(String(d.u).slice(0, 2), String(d.u).slice(-2));
      case 'takeback-yes':
        if (g.takeback()) { this.cancel(); this.turnStart = performance.now(); this.save(); }
        this.hooks.receive('reload', null); return this.engineTurn();
      case 'abort': g.end('aborted'); return this.over();
      case 'resign': g.resign(this.me); return this.over();
      case 'draw-claim': if (g.threefold) { g.end('draw'); this.over(); } return;
      case 'flag': if (g.clockRuns && this.left()[g.turn] <= 50) { g.flag(); this.over(); } return;
      case 'moretime': {
        const c: Color = this.me === 'w' ? 'b' : 'w';
        if (g.setup.clock && g.playing) { g.left[c] += 15000; this.save(); this.hooks.receive('clockInc', { color: name(c), time: 1500 }); }
        return;
      }
      case 'rematch-yes': return void this.rematch();
    }
  };
  private async rematch() { // colours change, as on lidraughts; a game from the book gets another position
    const s = { ...this.game.setup, color: (this.me === 'w' ? 'b' : 'w') as Color };
    if (s.book) try { s.fen = fullFen(s.variant, await drawPosition(s.variant, s.color, s.book as Balance)); } catch { /* the same position again */ }
    this.replaced = true; keepGame(new PlayGame(s)); this.hooks.restart();
  }
  private async userMove(from: string, to: string) {
    const g = this.game, done = Math.max(0, this.taken.length - 1);
    const fits = g.playing && g.turn === this.me ? this.candidates().filter(m => k2(done ? m.path[done - 1] : m.from) === from && k2(m.path[done]) === to) : [];
    if (!fits.length) return this.hooks.receive('reload', null); // not possible here: show the board as it is
    if (!this.taken.length) this.taken = [fits[0].from];
    this.taken.push(+to);
    let ends = fits.filter(x => x.path.length === this.taken.length - 1);
    const longer = fits.filter(x => x.path.length > this.taken.length - 1), capture = ends.find(x => x.captured.length), quiet = ends.find(x => !x.captured.length);
    // Altai draughts: a move with and one without a capture can have the same squares, and a capture may stop at a gate
    if (ends.length && (longer.length || (capture && quiet))) {
      const turn = this.turn, named: [string, Move | null][] = [];
      if (longer.length) named.push(['Go on capturing', null]);
      if (capture) named.push([longer.length ? 'Stop at the gate' : 'Capture', capture]);
      if (quiet) named.push(['Move without a capture', quiet]);
      const n = await this.hooks.choose('Which move?', capture && longer.length ? 'A capture may be stopped at the gate.' : 'There are several ways between these squares.', named.map(x => x[0]));
      if (turn !== this.turn || !g.playing) return;
      if (named[n][1]) ends = [named[n][1]!]; else { ends = []; return this.tellStep(longer[0], this.taken.length - 1, this.options()); }
    }
    const m = ends[0];
    if (m) { this.finish(m, this.elapsed()); this.engineTurn(); } else this.tellStep(fits[0], this.taken.length - 1, this.options());
  }

  // ---- moves ----
  /** One step of a capture that is not complete yet. */
  private tellStep(m: Move, steps: number, o: { dests: Record<string, string>; captLen?: number }) {
    const from = steps > 1 ? m.path[steps - 2] : m.from, to = m.path[steps - 1], n = (s: number) => this.game.pos.squareName(s);
    this.hooks.receive('move', { ply: this.ply, fen: ghostFen(this.game.pos, m, steps), san: n(from) + 'x' + n(to), uci: k2(from) + k2(to), dests: o.dests, captLen: o.captLen, clock: this.clock(), status: this.status() });
  }
  private finish(m: Move, ms: number) {
    const g = this.game, before = g.pos;
    this.taken = [];
    if (!g.play(m, ms)) return this.over();
    this.turnStart = performance.now();
    const o = this.options(), n = m.path.length, single = n > 1 ? { san: before.squareName(m.path[n - 2]) + 'x' + before.squareName(m.to), uci: k2(m.path[n - 2]) + k2(m.to) } : { san: before.san(m), uci: uciOf(m) };
    this.hooks.receive('move', { ply: this.ply, fen: fenOf(g.pos), ...single, dests: o.dests, captLen: o.captLen, clock: this.clock(), status: this.status(), winner: this.winner(), threefold: g.threefold });
    if (hasKingRule(g.pos.variant)) { const k = g.pos.km; this.hooks.receive('kingMoves', { white: k.w, black: k.b, whiteKing: k.wp ? k2(k.wp) : undefined, blackKing: k.bp ? k2(k.bp) : undefined }); }
    if (g.playing) this.save(); else this.over();
  }
  private cancel() { this.turn++; this.taken = []; window.api.playStop(); }
  private over() {
    this.cancel(); this.save();
    const t = this.game.left;
    this.hooks.receive('endData', { winner: this.winner(), status: this.status(), clock: this.game.setup.clock ? { wc: t.w / 10, bc: t.b / 10 } : undefined });
  }
  save(leaving = false) { // the clocks stand still while the game is closed
    if (this.replaced) return;
    if (leaving && this.game.clockRuns) { this.game.left[this.game.turn] = Math.max(1, this.left()[this.game.turn]); this.turnStart = performance.now(); }
    keepGame(this.game);
  }

  private async engineTurn() {
    const g = this.game, s = g.setup, turn = ++this.turn;
    if (!g.playing || g.turn === this.me) return;
    const wait = Math.max(150, thinkingTime(g)), k = g.start.km; // 150: the user's own move is still gliding
    const wolf = [k.w && k.wp ? 'W' + k.wp + '=' + k.w : '', k.b && k.bp ? 'B' + k.bp + '=' + k.b : ''].filter(Boolean).join(' ');
    let r: any = {}, m: Move | undefined;
    for (let round = 0; !m; round++) {
      if (round > 1) { // failed twice
        const again = await this.hooks.problem(r.error || s.engineName + ' gave no move');
        if (turn !== this.turn) return;
        if (!again) { g.end('aborted'); return this.over(); }
        this.turnStart = performance.now(); this.hooks.receive('reload', null);
      }
      r = await window.api.playMove({ engineId: s.engine, variant: s.variant, pos: hubPos(g.start) + (wolf ? ' wolf="' + wolf + '"' : ''), moves: g.moves.map((x, i) => hubMove(x, g.positions[i])), depth: s.depth, movetime: searchLimit(g) });
      if (turn !== this.turn) return;
      m = r.move ? moveFromHub(g.pos, r.move) : undefined;
    }
    const pause = (ms: number) => new Promise(f => setTimeout(f, ms));
    await pause(wait - this.elapsed());
    if (turn !== this.turn) return;
    const ms = this.elapsed();
    if (g.clockRuns && ms >= g.left[g.turn]) { g.flag(); return this.over(); }
    for (let i = 1; i < m.path.length; i++) {
      this.tellStep(m, i, { dests: {}, captLen: undefined });
      await pause(PAUSE);
      if (turn !== this.turn) return;
    }
    this.finish(m, ms);
  }
}

/** The game for the analysis board, with the path of the position after `ply`. */
export function toAnalysis(g: PlayGame, ply: number): { game: Game; orientation: string; path: string } {
  const s = g.setup, game = new Game(g.start.variant, s.fen ? g.start.fen() : undefined), d = new Date();
  let at: number[] = []; for (const m of g.moves) at = game.addMove(at, m);
  const engine = s.engineName + ' (depth ' + s.depth + ')', result = g.status === 'aborted' || g.playing ? '*' : g.winner ? (g.winner === 'w' ? '1-0' : '0-1') : '1/2-1/2';
  game.headers = { Event: 'Game against the computer', Date: [d.getFullYear(), k2(d.getMonth() + 1), k2(d.getDate())].join('.'), White: s.color === 'w' ? 'You' : engine, Black: s.color === 'w' ? engine : 'You', Result: result, TimeControl: timeControl(s) };
  return { game, orientation: name(s.color), path: g.moves.slice(0, Math.max(0, ply - startPly(g.start.fen()))).map((m, i) => idOf(g.positions[i], m)).join('') };
}
