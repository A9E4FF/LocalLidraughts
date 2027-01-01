// Live Engine: up to eight games between engines, played at the same time and watched side by side, or one of them large with the others
// small, as on the TV pages of lidraughts. The games are in core/live.ts; every board has engine processes of its own (app/engines.js).
import { Draughtsground } from '../ui/draughtsground/src/draughtsground';
import { LiveGame, LiveSettings, Pairing, KeptLive, Opening, Seat, MOST_BOARDS, nextGame, randomOpening, playMove, result, resultText, score, keep, restore, nameOf, seatOf, Match, count, eloText, gamesStudy } from '../core/live';
import { PlayGame, searchLimit } from '../core/play';
import { Position, VARIANTS, VariantKey, Move, Color } from '../core/rules';
import { BASE_VARIANT } from '../core/edition';
import { Game } from '../core/tree';
import { writePdn } from '../core/pdn';
import { studyToJson } from '../core/study';
import { hubPos, hubMove, moveFromHub } from '../core/analysis';
import { ghostFen } from './roundsrv';
import { drawPosition, hasBook } from './book';
import { getLook } from './look';
import { VARIANT_NAMES, MINUTES, SECONDS, fenProblem } from './playui';
import { META, coordSystem, fenOf, uciOf, idOf, strip, k2, startPly } from './treejson';

declare const window: any;
const KEY = 'ld.live', STEP = 220, FINISHED = 500;
const MOVETIMES = [0.1, 0.2, 0.5, 1, 2, 3, 5, 10, 15, 30, 60], PACES = [0, 0.3, 0.7, 1.5, 3], REST = 6000; // ms a finished game stays before the next one
type Score = { score: number; depth?: number };
interface Board { id: number; pairing: number; number: number; live: LiveGame; flip: boolean }
interface Kept { boards: { id: number; pairing: number; number: number; flip: boolean; g: KeptLive }[]; pairings: Pairing[]; finished: string[]; next: number; paused: boolean; again: boolean; pace: number; focus: number; matches?: Match[] }

export interface LiveHooks {
  engines(variant: string): { id: string; name: string }[];
  manageEngines(): void;
  ask(title: string, text: string, buttons: [string, string][]): Promise<string>;
  toast(text: string): void;
  current(): { variant: string; fen: string };
  analyse(game: Game, orientation: string, path: string): void;
  savePdn(name: string, text: string): Promise<unknown>;
  saveStudy(name: string, text: string): Promise<string | null>; // asks for the file; null = cancelled
}
export interface LiveScreen { boards(): number }

const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const button = (text: string, f: () => void, cls = '') => { const b = el('button', cls, text) as HTMLButtonElement; b.type = 'button'; b.onclick = f; return b; };
const sleep = (ms: number) => new Promise(f => setTimeout(f, ms));
const clockText = (ms: number) => { const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60); return s < 10 ? s.toFixed(1) : m + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const colorName = (c: Color) => (c === 'w' ? 'white' : 'black');

/** The game as a tree for the analysis board and for PDN. */
function toGame(p: Pairing, l: LiveGame, number: number): Game {
  const g = l.game, s = g.setup, game = new Game(g.start.variant, s.fen ? g.start.fen() : undefined), d = new Date();
  let at: number[] = []; for (const m of g.moves) at = game.addMove(at, m);
  const how = p.s.clock ? p.s.clock.initial + '+' + p.s.clock.increment : p.s.movetime + 's/move';
  game.headers = { Event: 'Live Engine game', Date: [d.getFullYear(), k2(d.getMonth() + 1), k2(d.getDate())].join('.'), Round: String(number), White: nameOf(p, l, 'w'), Black: nameOf(p, l, 'b'), Result: result(l), TimeControl: how };
  if (p.s.depth) game.headers.Depth = String(p.s.depth);
  return game;
}

/** One board: its game, its engines and what is drawn of it. */
class Runner {
  private token = 0;              // changes whenever a running search or pause has become useless
  private turnStart = 0;          // when the side to move began to calculate, 0 = its clock stands still
  private shown: { fen: string; uci: string } | null = null; // a step of a long capture
  private evals: Partial<Record<Color, Score>> = {};
  private status = '';
  error = '';
  readonly tile = el('div', 'lv-tile');
  private ground: any; private groundBig?: boolean;
  private readonly holder = el('div', 'lv-board');
  private readonly rows = [el('div', 'lv-player'), el('div', 'lv-player')]; // above and below the board
  private readonly foot = el('div', 'lv-foot');
  private readonly over = el('div', 'lv-over');
  constructor(readonly board: Board, private screen: Screen) {
    const frame = el('div', 'lv-frame'); frame.append(this.holder, this.over);
    const close = button('×', () => screen.remove(this), 'lv-close'); close.title = 'Stop this game and remove the board'; close.setAttribute('aria-label', close.title);
    this.tile.append(this.rows[0], frame, this.rows[1], this.foot, close);
    this.tile.dataset.board = String(board.id);
    this.tile.onclick = e => { if (!(e.target as HTMLElement).closest('button')) screen.focusOn(board.id); };
  }
  get live() { return this.board.live; }
  get pairing() { return this.screen.pairing(this.board.pairing); }
  private get game(): PlayGame { return this.board.live.game; }

  // ---- playing ----
  stop() { this.token++; this.turnStart = 0; this.shown = null; window.api.liveHalt(this.board.id); }
  close() { this.stop(); window.api.liveClose(this.board.id); }
  async run() {
    const token = ++this.token, alive = () => token === this.token;
    this.error = ''; this.turnStart = 0; this.shown = null; this.draw();
    while (alive() && !this.screen.paused) {
      const g = this.game;
      if (!g.playing) {
        if (!this.screen.again) return;
        this.status = resultText(this.live) + '. Next game soon.'; this.draw();
        await sleep(REST); if (!alive() || !this.screen.again) return;
        await this.screen.newGame(this); this.evals = {}; this.status = ''; this.screen.keep(); this.draw();
        continue;
      }
      const p = this.pairing, seat = seatOf(p, this.live, g.turn), s = p.s;
      this.status = 'Starting ' + seat.name + '\u2026';
      if (g.plies === this.live.opening || !this.started.has(seat.engine)) {
        // both engines are ready before the first clock runs
        for (const x of this.started.size ? [seat] : [seat, seatOf(p, this.live, other(g.turn))]) {
          const r = await window.api.liveStart(this.board.id, x.engine, s.variant);
          if (!alive()) return;
          if (r.error) return this.fail(r.error);
          this.started.add(x.engine);
        }
      }
      this.status = ''; this.turnStart = performance.now(); this.draw();
      const k = g.start.km, wolf = [k.w && k.wp ? 'W' + k.wp + '=' + k.w : '', k.b && k.bp ? 'B' + k.bp + '=' + k.b : ''].filter(Boolean).join(' ');
      let r: any, m: Move | undefined;
      for (let tries = 0; !m && tries < 2; tries++) {
        r = await window.api.liveMove({ board: this.board.id, engineId: seat.engine, variant: s.variant, pos: hubPos(g.start) + (wolf ? ' wolf="' + wolf + '"' : ''),
          moves: g.moves.map((x, i) => hubMove(x, g.positions[i])), depth: s.depth, movetime: g.setup.clock ? searchLimit(g) : s.movetime });
        if (!alive()) return;
        m = r.move ? moveFromHub(g.pos, r.move) : undefined;
      }
      if (!m) return this.fail(r.error || seat.name + ' gave no move');
      const ms = performance.now() - this.turnStart, mover = g.turn;
      this.turnStart = 0;
      if (r.score !== undefined) this.evals[mover] = { score: mover === 'w' ? r.score : -r.score, depth: r.depth };
      this.draw(ms);
      await sleep(this.screen.pace * 1000 - ms); if (!alive()) return; // no move appears sooner than this
      for (let i = 1; i < m.path.length; i++) {
        this.shown = { fen: ghostFen(g.pos, m, i), uci: k2(i > 1 ? m.path[i - 2] : m.from) + k2(m.path[i - 1]) }; this.draw(ms);
        await sleep(STEP); if (!alive()) return;
      }
      this.shown = null;
      playMove(this.live, m, ms);
      if (!g.playing) this.screen.finished(this);
      this.screen.keep(); this.draw();
    }
    this.draw();
  }
  private readonly started = new Set<string>();
  private fail(text: string) { this.error = text; this.turnStart = 0; this.started.clear(); window.api.liveClose(this.board.id); this.draw(); }
  forget() { this.started.clear(); this.evals = {}; this.status = ''; }
  abandon() { this.game.end('aborted'); this.screen.finished(this); }

  // ---- drawing ----
  private lastUci() {
    const g = this.game, n = g.plies; if (!n) return '';
    const m = g.moves[n - 1];
    return k2(m.path.length > 1 ? m.path[m.path.length - 2] : m.from) + k2(m.to);
  }
  private get bottom(): Color { return this.board.flip ? 'b' : 'w'; }
  drawBoard(big: boolean) {
    const g = this.game, v = g.start.variant, look = getLook(), meta = META[v.key], uci = this.shown ? this.shown.uci : this.lastUci();
    const config: any = {
      fen: this.shown ? this.shown.fen : fenOf(g.pos), orientation: colorName(this.bottom),
      lastMove: uci ? [uci.slice(0, 2), uci.slice(-2)] : [],
      highlight: { lastMove: true, kingMoves: !!v.frisian },
    };
    if (!this.ground || this.groundBig !== big || this.ground.variant !== v.key) {
      this.holder.className = 'lv-board variant-' + v.key + ' is' + meta.board; this.holder.textContent = '';
      const at = el('div'); this.holder.append(at);
      this.ground = Draughtsground(at, { ...config, viewOnly: true, boardSize: meta.dims, coordinates: big ? look.coords : 0, coordSystem: coordSystem(v.key, look.notation),
        animation: { enabled: true, duration: 200 }, drawable: { enabled: false } } as any);
      this.ground.variant = v.key; this.groundBig = big;
    } else this.ground.set(config);
  }
  /** Time on the clock of one side now, or '' without a clock. `spent`: the time of the move that is about to appear. */
  private time(c: Color, spent?: number): string {
    const g = this.game; if (!g.setup.clock) return '';
    let ms = g.left[c];
    if (g.clockRuns && g.turn === c) ms -= spent !== undefined ? spent : this.turnStart ? performance.now() - this.turnStart : 0;
    return clockText(ms);
  }
  drawClocks(spent?: number) {
    this.rows.forEach((row, i) => {
      const c = i ? this.bottom : other(this.bottom), t = row.querySelector('.lv-time') as HTMLElement | null;
      if (t) t.textContent = this.time(c, spent);
    });
  }
  draw(spent?: number) {
    const g = this.game, l = this.live, p = this.pairing;
    this.drawBoard(this.screen.focused === this.board.id);
    this.rows.forEach((row, i) => {
      const c = i ? this.bottom : other(this.bottom), ev = this.evals[c];
      row.textContent = ''; row.classList.toggle('turn', g.playing && g.turn === c);
      const piece = el('i', 'lv-dot ' + colorName(c)); piece.title = c === 'w' ? 'White' : 'Black';
      const name = el('span', 'lv-name', nameOf(p, l, c)); name.title = nameOf(p, l, c);
      const info = el('span', 'lv-eval', ev ? (ev.score > 0 ? '+' : '') + ev.score.toFixed(2) + (ev.depth ? ' d' + ev.depth : '') : '');
      info.title = 'The engine\u2019s own evaluation, + is good for White';
      row.append(piece, name, info);
      if (g.setup.clock) row.append(el('span', 'lv-time', this.time(c, spent)));
    });
    this.over.textContent = ''; this.over.hidden = !this.error && g.playing;
    if (this.error) this.over.append(el('p', '', this.error), button('Try again', () => this.run()));
    else if (!g.playing) this.over.append(el('p', '', resultText(l)));
    const plies = g.plies, move = Math.floor((plies + startPly(g.start.fen())) / 2) + 1;
    this.foot.textContent = 'Game ' + this.board.number + ' \u00b7 ' + (this.status || (this.screen.paused && g.playing ? 'Paused' : g.playing ? 'Move ' + move : result(l)));
    if (this.screen.focused === this.board.id) this.screen.drawPanel(this);
  }
  analyse(plies = this.game.plies) {
    const g = this.game, game = toGame(this.pairing, this.live, this.board.number);
    const path = g.moves.slice(0, plies).map((m, i) => idOf(g.positions[i], m)).join('');
    this.screen.hooks.analyse(game, colorName(this.bottom), path);
  }
  moves(): { text: string; ply: number; uci: string }[] { const g = this.game; return g.moves.map((m, i) => ({ text: g.positions[i].san(m), ply: i + 1, uci: uciOf(m) })); }
}

class Screen implements LiveScreen {
  paused = false; again = true; pace = 0.7; focused = 0;
  private runners: Runner[] = [];
  private pairings: Pairing[] = [];
  private done: string[] = [];    // the finished games as PDN
  private matches: Match[] = [];  // the score of each pair of engines, kept when boards are removed
  private next = 1;
  private readonly root = el('div'); private readonly bar = el('div', 'lv-bar'); private readonly grid = el('div', 'lv-grid'); private readonly panel = el('div', 'lv-panel');
  private readonly scores = el('div', 'lv-scores');
  private gone = false;           // the page is being left: keep what was stored
  constructor(readonly hooks: LiveHooks) {
    this.root.id = 'live';
    this.root.append(this.bar, this.scores, this.grid);
    this.grid.append(this.panel);
    const box = document.querySelector('.content_box')!; box.innerHTML = ''; box.append(this.root);
    document.body.classList.add('live-mode');
    let k: Kept | null = null;
    try { k = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* unreadable: an empty screen */ }
    if (k) {
      this.pairings = k.pairings; this.done = k.finished; this.next = k.next; this.paused = k.paused; this.again = k.again; this.pace = k.pace; this.focused = k.focus;
      this.matches = k.matches || [];
      // kept by a version without matches: the scores of the boards that are there
      if (!k.matches) for (const p of k.pairings) if (p.wins[0] + p.wins[1] + p.draws) this.matches.push({ key: 'old ' + p.id, variant: p.s.variant, a: p.s.a, b: p.s.b, depth: p.s.depth, clock: p.s.clock, movetime: p.s.movetime, wins: p.wins[0], draws: p.draws, losses: p.wins[1] });
      for (const b of k.boards) try { this.add({ id: b.id, pairing: b.pairing, number: b.number, flip: b.flip, live: restore(b.g) }); } catch (e) { console.log('a kept game is unreadable', e); }
    }
    window.addEventListener('beforeunload', () => { this.keep(); this.gone = true; });
    window.addEventListener('resize', () => this.layout());
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.focused && !document.querySelector('#lvbox, .ldask, #enginebox[style*=flex]')) this.focusOn(0); });
    setInterval(() => this.runners.forEach(r => { if (!this.paused && r.live.game.playing) r.drawClocks(); }), 100);
    this.drawBar(); this.layout();
    this.runners.forEach(r => r.run());
  }
  boards() { return this.runners.length; }
  pairing(id: number) { return this.pairings.find(p => p.id === id)!; }

  keep() {
    if (this.gone) return;
    const k: Kept = { boards: this.runners.map(r => ({ id: r.board.id, pairing: r.board.pairing, number: r.board.number, flip: r.board.flip, g: keep(r.board.live) })),
      pairings: this.pairings.filter(p => this.runners.some(r => r.board.pairing === p.id)), finished: this.done, next: this.next, paused: this.paused, again: this.again, pace: this.pace, focus: this.focused, matches: this.matches };
    try { localStorage.setItem(KEY, JSON.stringify(k)); }
    catch { this.done = this.done.slice(Math.ceil(this.done.length / 2)); this.hooks.toast('There is no room to keep all finished games. Save them as PDN.'); }
  }
  private add(board: Board) { const r = new Runner(board, this); this.runners.push(r); this.grid.append(r.tile); return r; }

  private async opening(p: Pairing) {
    const s = p.s;
    if (s.opening === 'random') return () => randomOpening(s.variant);
    const fen = s.opening === 'fen' ? s.fen : s.opening === 'book' ? Position.fromFen(VARIANTS[s.variant], await drawPosition(s.variant, 'w', 'equal')).fen() : '';
    return () => ({ fen, moves: [] });
  }
  async newGame(r: Runner) {
    const p = r.pairing;
    const draw = await this.opening(p);
    r.board.live = nextGame(p, draw); r.board.number++; r.forget(); // the engines are told about the new game before its first move
  }
  finished(r: Runner) {
    const p = r.pairing;
    if (result(r.live) === '*') return;
    if (!r.live.scored) count(this.matches, p, r.live);
    score(p, r.live);
    this.done.push(writePdn(toGame(p, r.live, r.board.number)));
    if (this.done.length > FINISHED) this.done.shift();
    const height = this.scores.offsetHeight;
    this.drawBar();
    if (this.scores.offsetHeight !== height) this.layout(); // one more line of scores
  }

  async addGames(s: LiveSettings, count: number) {
    const p: Pairing = { id: this.next++, s, wins: [0, 0], draws: 0 };
    this.pairings.push(p);
    let draw: Awaited<ReturnType<Screen['opening']>>;
    const made: Runner[] = [];
    for (let i = 0; i < count && this.runners.length < MOST_BOARDS; i++) {
      draw = await this.opening(p);
      made.push(this.add({ id: this.next++, pairing: p.id, number: 1, flip: false, live: nextGame(p, draw) }));
    }
    this.focused = 0; this.paused = false;
    this.drawBar(); this.layout(); this.keep();
    this.runners.forEach(r => { if (made.includes(r)) r.run(); });
    if (this.runners.length > (navigator.hardwareConcurrency || 8)) this.hooks.toast('There are more games than processors: the engines share them and play weaker.');
  }
  remove(r: Runner) {
    r.close(); r.tile.remove();
    this.runners.splice(this.runners.indexOf(r), 1);
    if (this.focused === r.board.id) this.focused = 0;
    this.drawBar(); this.layout(); this.keep();
  }
  private pause(on: boolean) {
    this.paused = on;
    this.runners.forEach(r => { if (on) { r.stop(); r.draw(); } else r.run(); });
    this.drawBar(); this.keep();
  }
  focusOn(id: number) { this.focused = this.focused === id ? 0 : id; this.layout(); this.keep(); }

  private drawBar() {
    const bar = this.bar; bar.textContent = '';
    const add = button('Add games\u2026', () => this.openSetup(), 'primary'); add.id = 'lv-add';
    add.disabled = this.runners.length >= MOST_BOARDS; if (add.disabled) add.title = 'All ' + MOST_BOARDS + ' boards are in use';
    const pause = button(this.paused ? 'Resume' : 'Pause', () => this.pause(!this.paused)); pause.id = 'lv-pause'; pause.disabled = !this.runners.length;
    const clear = button('Remove all', async () => {
      if ((await this.hooks.ask('Remove all boards?', 'The running games stop. Finished games stay in the list until you clear it.', [['cancel', 'Cancel'], ['ok', 'Remove all']])) !== 'ok') return;
      [...this.runners].forEach(r => this.remove(r));
    }); clear.id = 'lv-clear'; clear.disabled = !this.runners.length;
    const again = el('label'), box = el('input') as HTMLInputElement; box.type = 'checkbox'; box.id = 'lv-again'; box.checked = this.again;
    box.onchange = () => { this.again = box.checked; this.keep(); if (this.again) this.runners.forEach(r => { if (!r.live.game.playing) r.run(); }); };
    again.append(box, ' New game when one ends');
    const pace = el('label', '', 'Pace '), sel = el('select') as HTMLSelectElement; sel.id = 'lv-pace';
    PACES.forEach(x => sel.add(new Option(x ? 'a move in ' + x + ' s or more' : 'as fast as the engines', String(x))));
    sel.value = String(this.pace); sel.onchange = () => { this.pace = +sel.value; this.keep(); }; pace.append(sel);
    const save = button('Save PDN (' + this.done.length + ')\u2026', () => this.hooks.savePdn('live-engine-games.pdn', this.done.join('\n'))); save.id = 'lv-save'; save.disabled = !this.done.length; save.title = 'The finished games as one PDN file';
    const study = button('Save as study\u2026', () => this.saveStudy()); study.id = 'lv-study'; study.disabled = !this.done.length && !this.runners.length; study.title = 'The finished games and those now running, as a .lstudy file';
    const forget = button('Clear', () => { this.done = []; this.matches = []; this.drawBar(); this.layout(); this.keep(); }); forget.id = 'lv-forget'; forget.title = 'Empty the list of finished games and set the scores to 0'; forget.disabled = !this.done.length && !this.matches.length;
    bar.append(add, pause, clear, again, pace, el('span', 'lv-space'), study, save, forget);
    this.scores.textContent = '';
    for (const m of this.matches) this.scores.append(this.matchLine(m));
  }
  private matchLine(m: Match) {
    const n = m.wins + m.draws + m.losses, self = m.a.engine === m.b.engine;
    const time = m.clock ? m.clock.initial / 60 + '+' + m.clock.increment : m.movetime + ' s a move';
    const line = el('div', 'lv-match', VARIANT_NAMES.find(v => v[0] === m.variant)![1] + ', ' + time + (m.depth ? ', depth ' + m.depth : '') + ': ');
    if (self) line.append(m.a.name + ' against itself (' + n + ' finished)');
    else {
      line.append(m.a.name + ' ' + (m.wins + m.draws / 2) + ' : ' + (m.losses + m.draws / 2) + ' ' + m.b.name + ' (+' + m.wins + ' =' + m.draws + ' \u2212' + m.losses + ')');
      const elo = el('span', 'lv-elo', eloText(m.wins, m.draws, m.losses));
      elo.title = 'How much stronger ' + m.a.name + ' is than ' + m.b.name + ' in this match, with the 95% confidence interval. With few games the range is wide and rough.';
      line.append(elo);
    }
    return line;
  }

  /** The finished games and those now running, each a chapter of a study file. */
  private async saveStudy() {
    const running = this.runners.filter(r => r.live.game.playing && r.live.game.plies > r.live.opening).map(r => writePdn(toGame(r.pairing, r.live, r.board.number)));
    const games = this.done.concat(running);
    if (!games.length) return this.hooks.toast('There are no games with moves to save yet.');
    const d = new Date(), name = 'Engine games ' + d.getFullYear() + '-' + k2(d.getMonth() + 1) + '-' + k2(d.getDate());
    const scores = this.matches.map(m => this.matchLine(m).textContent).join('\n');
    try {
      const file = await this.hooks.saveStudy(name + '.lstudy', studyToJson(gamesStudy(name, games, scores)));
      if (file) this.hooks.toast('Saved ' + games.length + (games.length === 1 ? ' game' : ' games') + (running.length ? ', ' + running.length + ' of them unfinished,' : '') + ' to ' + file);
    } catch (e: any) { this.hooks.toast('The study could not be saved: ' + e.message); }
  }

  /** Sizes: all boards as large as they fit side by side, or one large with the list of moves and the others small. */
  layout() {
    const focus = this.runners.find(r => r.board.id === this.focused);
    if (!focus) this.focused = 0;
    this.grid.classList.toggle('focus', !!focus);
    let empty = this.grid.querySelector('.lv-empty');
    if (!this.runners.length && !empty) { empty = el('p', 'lv-empty', 'No games yet. \u201cAdd games\u2026\u201d starts up to ' + MOST_BOARDS + ' games between your engines, watched side by side.'); this.grid.append(empty); }
    else if (this.runners.length && empty) empty.remove();
    const W = this.grid.clientWidth, H = window.innerHeight - this.grid.getBoundingClientRect().top - 10, CHROME = 62, GAP = 12, n = this.runners.length;
    this.grid.style.height = Math.max(200, H) + 'px';
    if (focus) {
      const big = Math.max(240, Math.min(H - CHROME, W - 360)), side = W - big - GAP * 2, others = n - 1;
      // the small boards go below the list of moves, as large as two or more rows allow
      let small = 0;
      if (others) for (let cols = 1; cols <= others; cols++) small = Math.max(small, Math.min((side - (cols - 1) * GAP) / cols, (H * 0.62 - Math.ceil(others / cols) * (CHROME + GAP)) / Math.ceil(others / cols)));
      small = Math.max(96, Math.floor(small));
      focus.tile.style.width = big + 'px'; focus.tile.classList.add('big'); focus.tile.classList.remove('tiny');
      let x = 0, y = 0; const perRow = Math.max(1, Math.floor((side + GAP) / (small + GAP)));
      const rows = Math.ceil(others / perRow), panelH = Math.max(140, H - rows * (small + CHROME + GAP));
      this.panel.hidden = false;
      Object.assign(this.panel.style, { left: big + GAP * 2 + 'px', top: '0', width: side + 'px', height: panelH - GAP + 'px' });
      Object.assign(focus.tile.style, { left: '0', top: '0' });
      for (const r of this.runners) if (r !== focus) {
        r.tile.classList.remove('big'); r.tile.classList.toggle('tiny', small < 200);
        Object.assign(r.tile.style, { width: small + 'px', left: big + GAP * 2 + x * (small + GAP) + 'px', top: panelH + y * (small + CHROME + GAP) + 'px' });
        if (++x === perRow) { x = 0; y++; }
      }
    } else {
      this.panel.hidden = true;
      let best = 0, cols = 1;
      for (let c = 1; c <= n; c++) { const rows = Math.ceil(n / c), s = Math.min((W - (c - 1) * GAP) / c, (H - rows * (CHROME + GAP)) / rows); if (s > best) { best = s; cols = c; } }
      const size = Math.max(150, Math.floor(best)), rows = Math.ceil(n / cols), left = Math.max(0, (W - cols * size - (cols - 1) * GAP) / 2);
      this.runners.forEach((r, i) => {
        const inRow = i >= (rows - 1) * cols ? n - (rows - 1) * cols : cols, shift = (cols - inRow) * (size + GAP) / 2;
        r.tile.classList.remove('big'); r.tile.classList.toggle('tiny', size < 200);
        Object.assign(r.tile.style, { width: size + 'px', left: left + shift + (i % cols) * (size + GAP) + 'px', top: Math.floor(i / cols) * (size + CHROME + GAP) + 'px' });
      });
    }
    this.runners.forEach(r => r.draw());
    document.body.dispatchEvent(new Event('draughtsground.resize'));
  }

  private panelShown = '';
  drawPanel(r: Runner) {
    const moves = r.moves(), l = r.live, p = r.pairing;
    const now = r.board.id + ':' + r.board.number + ':' + moves.length + ':' + l.game.status + r.board.flip;
    if (now === this.panelShown) return;
    this.panelShown = now;
    const panel = this.panel; panel.textContent = '';
    const s = p.s, how = (s.clock ? clockText(s.clock.initial * 1000) + ' + ' + s.clock.increment + ' s' : s.movetime + ' s a move') + (s.depth ? ', depth ' + s.depth : '');
    panel.append(el('h3', '', nameOf(p, l, 'w') + ' \u2013 ' + nameOf(p, l, 'b')), el('p', 'lv-sub', VARIANT_NAMES.find(v => v[0] === s.variant)![1] + ' \u00b7 ' + how + (l.game.playing ? '' : ' \u00b7 ' + resultText(l))));
    const list = el('div', 'lv-moves'); panel.append(list);
    const black = startPly(l.game.start.fen());
    moves.forEach((m, i) => {
      const ply = i + black;
      if (ply % 2 === 0 || !i) list.append(el('index', '', Math.floor(ply / 2) + 1 + (ply % 2 ? '\u2026' : '.')));
      const b = button(window.ldAlg && s.variant === 'brazilian' ? window.ldAlg(m.text) : m.text, () => r.analyse(m.ply), i < l.opening ? 'book' : '');
      b.title = 'Open the game on the analysis board at this move'; list.append(b);
    });
    const row = el('div', 'lv-actions');
    const an = button('Analyse', () => r.analyse(), 'primary'); an.id = 'lv-analyse'; an.title = 'Open this game on the analysis board. The games here wait until you come back.';
    const flip = button('Flip', () => { r.board.flip = !r.board.flip; this.panelShown = ''; r.draw(); this.keep(); }); flip.id = 'lv-flip';
    const back = button('All games', () => this.focusOn(0)); back.id = 'lv-back';
    row.append(back, flip, an);
    if (l.game.playing) row.append(button('Stop game', () => { r.stop(); r.abandon(); this.keep(); this.panelShown = ''; r.run(); }));
    panel.append(row);
    list.scrollTop = list.scrollHeight;
  }

  private openSetup() {
    openSetup(this.hooks, MOST_BOARDS - this.runners.length, (s, n) => this.addGames(s, n).catch(e => this.hooks.toast('The games could not be started: ' + e.message)));
  }
}

// ---- the window for new games ----
interface Choice { variant: VariantKey; a: string; b: string; count: number; how: 'move' | 'clock'; movetime: number; minutes: number; increment: number; depth: number; opening: Opening; fen: string }
const DEFAULT: Choice = { variant: BASE_VARIANT, a: '', b: '', count: 4, how: 'move', movetime: 1, minutes: 1, increment: 1, depth: 0, opening: 'random', fen: '' };

function openSetup(h: LiveHooks, room: number, start: (s: LiveSettings, count: number) => void) {
  if (document.getElementById('lvbox') || room < 1) return;
  let c: Choice = { ...DEFAULT };
  try { c = { ...DEFAULT, ...JSON.parse(localStorage.getItem('ld.liveSetup') || '{}') }; } catch { /* the usual choices */ }
  const now = h.current();
  if (!localStorage.getItem('ld.liveSetup') && VARIANT_NAMES.some(v => v[0] === now.variant)) c.variant = now.variant as VariantKey;
  if (!VARIANT_NAMES.some(v => v[0] === c.variant)) c.variant = BASE_VARIANT;
  if (!MOVETIMES.includes(c.movetime)) c.movetime = 1;
  if (!MINUTES.includes(c.minutes)) c.minutes = 1;
  if (!SECONDS.includes(c.increment)) c.increment = 1;
  c.count = Math.max(1, Math.min(room, c.count || 4)); c.fen = '';
  const bg = el('div'); bg.id = 'lvbox';
  const option = (v: string | number, t: string | number) => `<option value="${v}">${t}</option>`;
  bg.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="lv-title"><button class="pclose" title="Close" aria-label="Close">\u00d7</button>
    <h2 id="lv-title">New engine games</h2>
    <div class="pgrid">
      <label for="lv-count">Games</label><select id="lv-count">${Array.from({ length: room }, (_, i) => option(i + 1, i + 1)).join('')}</select>
      <label for="lv-variant">Variant</label><select id="lv-variant">${VARIANT_NAMES.map(([v, t]) => option(v, t)).join('')}</select>
      <label for="lv-a">First engine</label><div class="prow"><select id="lv-a"></select><button id="lv-engines" type="button">Engines\u2026</button></div>
      <label for="lv-b">Second engine</label><select id="lv-b"></select>
      <label for="lv-opening">Openings</label><select id="lv-opening">${option('random', 'Varied: a few random moves')}${option('book', 'Equal book positions')}${option('start', 'Starting position')}${option('fen', 'From position')}</select>
      <label for="lv-fen" class="pfen">FEN</label><input id="lv-fen" class="pfen" type="text" spellcheck="false">
      <label for="lv-how">Time</label><select id="lv-how">${option('move', 'Time for each move')}${option('clock', 'Clock for the whole game')}</select>
      <label for="lv-movetime" class="pmove">Seconds a move</label><select id="lv-movetime" class="pmove">${MOVETIMES.map(x => option(x, x)).join('')}</select>
      <label for="lv-min" class="pclock">Minutes per side</label><select id="lv-min" class="pclock">${MINUTES.map(x => option(x, x)).join('')}</select>
      <label for="lv-inc" class="pclock">Increment in seconds</label><select id="lv-inc" class="pclock">${SECONDS.map(x => option(x, x)).join('')}</select>
      <label for="lv-depth">Search depth</label><select id="lv-depth">${option(0, 'No limit')}${Array.from({ length: 30 }, (_, i) => option(i + 1, i + 1)).join('')}</select>
    </div>
    <p class="hint">Each opening is played twice with the colours changed, when the two engines differ. Every engine gets one thread.</p><p class="perr" id="lv-error" role="alert"></p>
    <div class="row"><button type="button" id="lv-cancel">Cancel</button><button type="button" id="lv-go" class="primary">Start</button></div></div>`;
  const q = (id: string) => bg.querySelector('#lv-' + id) as any;
  const close = () => { document.removeEventListener('keydown', key, true); bg.remove(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const fill = () => {
    const list = h.engines(c.variant);
    for (const id of ['a', 'b'] as const) {
      const sel = q(id); sel.innerHTML = ''; list.forEach(e => sel.add(new Option(e.name, e.id)));
      sel.value = (list.find(e => e.id === c[id]) || list[id === 'b' && list.length > 1 ? 1 : 0] || { id: '' }).id; c[id] = sel.value;
    }
  };
  const show = () => {
    q('opening').options[1].hidden = q('opening').options[1].disabled = !hasBook(c.variant);
    if (c.opening === 'book' && !hasBook(c.variant)) c.opening = 'random';
    q('count').value = c.count; q('variant').value = c.variant; q('opening').value = c.opening; q('how').value = c.how; q('movetime').value = c.movetime; q('min').value = c.minutes; q('inc').value = c.increment; q('depth').value = c.depth;
    bg.querySelectorAll<HTMLElement>('.pfen').forEach(e => { e.hidden = c.opening !== 'fen'; });
    bg.querySelectorAll<HTMLElement>('.pmove').forEach(e => { e.hidden = c.how !== 'move'; }); bg.querySelectorAll<HTMLElement>('.pclock').forEach(e => { e.hidden = c.how !== 'clock'; });
    const bad = !c.a || !c.b ? 'No engine is set up for this variant. Add one under \u201cEngines\u2026\u201d.' : c.how === 'clock' && !c.minutes && !c.increment ? 'Choose some time for the clock.' : c.opening === 'fen' ? fenProblem(c.variant, q('fen').value) : '';
    q('error').textContent = bad; q('go').disabled = !!bad;
  };
  q('count').onchange = () => { c.count = +q('count').value; };
  q('variant').onchange = () => { c.variant = q('variant').value; fill(); q('fen').value = c.variant === now.variant ? now.fen : ''; show(); };
  for (const id of ['a', 'b'] as const) q(id).onchange = () => { c[id] = q(id).value; show(); };
  q('opening').onchange = () => { c.opening = q('opening').value; if (c.opening === 'fen' && !q('fen').value && c.variant === now.variant) q('fen').value = now.fen; show(); };
  q('fen').oninput = show;
  q('how').onchange = () => { c.how = q('how').value; show(); };
  q('movetime').onchange = () => { c.movetime = +q('movetime').value; };
  q('min').onchange = () => { c.minutes = +q('min').value; show(); };
  q('inc').onchange = () => { c.increment = +q('inc').value; show(); };
  q('depth').onchange = () => { c.depth = +q('depth').value; };
  q('engines').onclick = () => { close(); h.manageEngines(); };
  q('cancel').onclick = close;
  (bg.querySelector('.pclose') as HTMLElement).onclick = close;
  bg.onmousedown = e => { if (e.target === bg) close(); };
  q('go').onclick = () => {
    const seat = (id: 'a' | 'b'): Seat => ({ engine: c[id], name: q(id).selectedOptions[0].text });
    localStorage.setItem('ld.liveSetup', JSON.stringify(c));
    const fen = c.opening === 'fen' ? Position.fromFen(VARIANTS[c.variant], strip(q('fen').value.trim())).fen() : '';
    close();
    start({ variant: c.variant, a: seat('a'), b: seat('b'), depth: c.depth, clock: c.how === 'clock' ? { initial: c.minutes * 60, increment: c.increment } : null, movetime: c.movetime, opening: c.opening, fen }, c.count);
  };
  document.addEventListener('keydown', key, true);
  fill(); show(); document.body.append(bg); q('go').focus();
}

export function startLive(h: LiveHooks): LiveScreen { return new Screen(h); }
