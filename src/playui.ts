// "Play with the computer": the window with the choices for a new game, laid out like the one on lidraughts, and the start of the game screen.
import { app as roundApp } from '../ui/round/src/main';
import { PlayGame, Setup, Think } from '../core/play';
import { Position, VARIANTS, VariantKey, colorOf } from '../core/rules';
import { RoundServer, keepGame, fullFen, Kept } from './roundsrv';
import { Balance, BALANCES, drawPosition, hasBook, loadBook, suits } from './book';
import { getLook, pieceImage } from './look';
import { BASE_VARIANT, offered } from '../core/edition';
import { strip } from './treejson';

declare const window: any;
type Choice = Omit<Setup, 'engineName' | 'color' | 'clock'> & { engines: Record<string, string>; timed: boolean; minutes: number; increment: number; fromFen: boolean; book: boolean; balance: Balance };
const DEFAULT: Choice = { variant: BASE_VARIANT, fen: '', fromFen: false, book: false, balance: 'any', engine: '', engines: {}, depth: 10, timed: true, minutes: 5, increment: 3, think: 'normal' };
// the steps of lidraughts' sliders
const range = (a: number, b: number, step: number) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
export const MINUTES = [0, 0.25, 0.5, 0.75, 1, 1.5, ...range(2, 20, 1), ...range(25, 45, 5), ...range(60, 180, 15)];
export const SECONDS = [...range(0, 20, 1), ...range(25, 45, 5), ...range(60, 180, 30)];
const FRACTION: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };
const THINK: [Think, string][] = [['none', 'None: moves as soon as it is ready'], ['short', 'Short: a second or two'], ['normal', 'Normal: about 4 seconds'], ['long', 'Long: about 10 seconds']];
/** Variants with an engine. */
const ALL_NAMES: [VariantKey, string][] = [['standard', 'International'], ['brazilian', 'Brazilian'], ['frisian', 'Frisian'], ['frisian8', 'Frisian 8x8'], ['frisian12', 'Frisian 12x12'], ['frisian14', 'Frisian 14x14'], ['russian', 'Russian'], ['dameo', 'Dameo'], ['altai', 'Altai draughts'], ['turkish', 'Turkish draughts'], ['artamonov', 'Artamonov\u2019s checkers']];
export const VARIANT_NAMES = ALL_NAMES.filter(v => offered(v[0]));

function lastChoice(): Choice {
  let c: any = {}; try { c = JSON.parse(localStorage.getItem('ld.playSetup') || '{}') || {}; } catch { /* unreadable: the usual choices */ }
  const out: Choice = { ...DEFAULT, ...c };
  if (!VARIANT_NAMES.some(v => v[0] === out.variant)) out.variant = BASE_VARIANT;
  if (!THINK.some(t => t[0] === out.think)) out.think = 'normal';
  if (!BALANCES.some(b => b[0] === out.balance)) out.balance = 'any';
  if (!MINUTES.includes(out.minutes)) out.minutes = 5;
  if (!SECONDS.includes(out.increment)) out.increment = 3;
  out.depth = Math.max(1, Math.min(30, Math.round(+out.depth) || 10));
  if (!out.engines || typeof out.engines !== 'object') out.engines = {};
  return out;
}
/** Why a game cannot start from this FEN, or ''. */
export function fenProblem(variant: VariantKey, fen: string): string {
  if (!/^\s*[WB]:[WB]/.test(fen)) return 'This is not a FEN. It looks like W:W31,32,K40:B1,2,K7.';
  const p = Position.fromFen(VARIANTS[variant], fen), has = (c: string) => p.board.some(x => !!x && colorOf(x) === c);
  const biys = p.board.filter(x => x && x.length > 1);
  if (variant === 'altai' && (biys.length !== 2 || biys[0] === biys[1])) return 'Both sides need one biy, written with a Y: Y53.';
  if (VARIANTS[variant].shared) return !p.board.some(Boolean) ? 'There are no pieces.' : !p.legalMoves().length ? 'The game is over in this position.' : ''; // the pieces belong to both sides, and a man may stand anywhere
  const last = variant === 'altai' ? p.board.some((x, s) => (x === 'w' && s <= 3) || (x === 'b' && s >= 60)) : p.board.some((x, s) => (x === 'w' && p.geo.row[s] === 0) || (x === 'b' && p.geo.row[s] === p.geo.size - 1));
  if (!has('w') || !has('b')) return 'Both sides need at least one piece.';
  if (last) return 'A man on the last row would already be a king.';
  if (!p.legalMoves().length) return 'The side to move has no move here.';
  return '';
}

export interface SetupHooks {
  engines(variant: string): { id: string; name: string }[];
  manageEngines(): void;
  current(): { variant: string; fen: string; fromFen?: boolean }; // the position on the board now; fromFen: play from it
  start(): void;                               // the new game has been stored: show it
  mayReplace(): Promise<boolean>;              // a running game would be lost
}

export function openSetup(h: SetupHooks) {
  if (document.getElementById('playbox')) return;
  const c = lastChoice(), now = h.current(), look = getLook();
  if (VARIANT_NAMES.some(v => v[0] === now.variant)) c.variant = now.variant as VariantKey;
  c.fromFen = !!now.fromFen; c.fen = ''; if (c.fromFen) c.book = false;
  const bg = document.createElement('div'); bg.id = 'playbox';
  const option = (v: string, t: string) => `<option value="${v}">${t}</option>`;
  bg.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="play-title"><button class="pclose" title="Close" aria-label="Close">×</button>
    <h2 id="play-title">Play with the computer</h2>
    <div class="pgrid">
      <label for="play-variant">Variant</label><select id="play-variant">${VARIANT_NAMES.map(([v, t]) => option(v, t)).join('')}</select>
      <label for="play-from">Start</label><select id="play-from">${option('', 'Starting position')}${option('fen', 'From position')}${option('book', 'Random book position')}</select>
      <label for="play-balance" class="pbook">Position</label><select id="play-balance" class="pbook">${BALANCES.map(([v, t]) => option(v, t)).join('')}</select>
      <label for="play-fen" class="pfen">FEN</label><input id="play-fen" class="pfen" type="text" spellcheck="false">
      <label for="play-engine">Engine</label><div class="prow"><select id="play-engine"></select><button id="play-engines" type="button">Engines…</button></div>
      <label for="play-depth">Search depth</label><div class="prow"><input id="play-depth" type="range" min="1" max="30"><output id="play-depth-now"></output></div>
      <label for="play-think">Thinking time</label><select id="play-think">${THINK.map(([v, t]) => option(v, t)).join('')}</select>
      <label for="play-timed">Time control</label><select id="play-timed">${option('1', 'Real time')}${option('', 'Unlimited')}</select>
      <label for="play-min" class="pclock">Minutes per side</label><div class="prow pclock"><input id="play-min" type="range" min="0" max="${MINUTES.length - 1}"><output id="play-min-now"></output></div>
      <label for="play-inc" class="pclock">Increment in seconds</label><div class="prow pclock"><input id="play-inc" type="range" min="0" max="${SECONDS.length - 1}"><output id="play-inc-now"></output></div>
    </div>
    <p class="hint" id="play-book-hint"></p><p class="hint" id="play-hint"></p><p class="perr" id="play-error" role="alert"></p>
    <div class="pcolors"><button data-c="b" title="Black" aria-label="Play as Black"><i></i></button><button data-c="r" class="random" title="Random side" aria-label="Random side"><i></i><i></i></button><button data-c="w" title="White" aria-label="Play as White"><i></i></button></div></div>`;
  const q = (id: string) => bg.querySelector('#play-' + id) as any;
  const pic = (w: boolean) => pieceImage(look, look.pieces, w, true), icons = bg.querySelectorAll<HTMLElement>('.pcolors i');
  [false, true, false, true].forEach((w, i) => { icons[i].style.backgroundImage = pic(w); });
  const close = () => { document.removeEventListener('keydown', key, true); bg.remove(); };
  const key = (e: KeyboardEvent) => { if (document.querySelector('.ldask')) return; if (e.key === 'Escape') close(); e.stopPropagation(); }; // the board's shortcuts rest

  const fillEngines = () => {
    const list = h.engines(c.variant), sel = q('engine'); sel.innerHTML = '';
    list.forEach(e => sel.add(new Option(e.name, e.id)));
    const want = c.engines[c.variant]; sel.value = (list.find(e => e.id === want) || list[0] || { id: '' }).id;
    c.engine = sel.value;
  };
  let count = ''; // how many positions the book has for each choice
  const bookHint = () => {
    const what = { any: 'Any position of the book.', me: 'You start with a small advantage.', equal: 'Neither side has an advantage worth mentioning.', engine: 'The engine starts with a small advantage.' }[c.balance];
    loadBook(c.variant).then(b => { const n = b.filter(e => suits(e[1], 'w', c.balance)).length, m = b.filter(e => suits(e[1], 'b', c.balance)).length, t = n === m ? n.toLocaleString('en') + ' positions.' : n.toLocaleString('en') + ' positions as White, ' + m.toLocaleString('en') + ' as Black.'; if (t !== count) { count = t; show(); } }, () => { /* said when the game starts */ });
    return what + ' ' + count;
  };
  const show = () => {
    const book = c.book && hasBook(c.variant); q('from').options[2].hidden = q('from').options[2].disabled = !hasBook(c.variant); q('balance').value = c.balance;
    q('variant').value = c.variant; q('from').value = c.fromFen ? 'fen' : book ? 'book' : ''; q('depth').value = c.depth; q('think').value = c.think; q('timed').value = c.timed ? '1' : '';
    q('min').value = MINUTES.indexOf(c.minutes); q('inc').value = SECONDS.indexOf(c.increment);
    q('depth-now').textContent = c.depth; q('min-now').textContent = FRACTION[c.minutes] || (c.minutes === 1.5 ? '1½' : c.minutes); q('inc-now').textContent = c.increment;
    bg.querySelectorAll<HTMLElement>('.pfen').forEach(e => { e.hidden = !c.fromFen; }); bg.querySelectorAll<HTMLElement>('.pbook').forEach(e => { e.hidden = !book; }); bg.querySelectorAll<HTMLElement>('.pclock').forEach(e => { e.hidden = !c.timed; });
    q('book-hint').hidden = !book; if (book) q('book-hint').textContent = bookHint();
    q('hint').textContent = 'A higher depth plays stronger. ' + (c.timed ? 'The engine uses less depth and less thinking time when its clock runs low.' : 'Without a clock the engine calculates for 30 seconds at most.');
    const bad = !c.engine ? 'No engine is set up for this variant. Add one under “Engines…”.' : c.timed && !c.minutes && !c.increment ? 'Choose some time for the clock.' : c.fromFen ? fenProblem(c.variant, q('fen').value) : '';
    q('error').textContent = bad; bg.querySelectorAll<HTMLButtonElement>('.pcolors button').forEach(b => { b.disabled = !!bad; });
  };
  q('variant').onchange = () => { c.variant = q('variant').value; fillEngines(); if (c.fromFen) q('fen').value = c.variant === now.variant ? now.fen : ''; show(); };
  q('from').onchange = () => { c.fromFen = q('from').value === 'fen'; c.book = q('from').value === 'book'; if (c.fromFen && !q('fen').value && c.variant === now.variant) q('fen').value = now.fen; show(); };
  q('fen').oninput = show;
  q('balance').onchange = () => { c.balance = q('balance').value; count = ''; show(); };
  q('engine').onchange = () => { c.engine = c.engines[c.variant] = q('engine').value; show(); };
  q('engines').onclick = () => { close(); h.manageEngines(); };
  q('depth').oninput = () => { c.depth = +q('depth').value; show(); };
  q('think').onchange = () => { c.think = q('think').value; show(); };
  q('timed').onchange = () => { c.timed = !!q('timed').value; show(); };
  q('min').oninput = () => { c.minutes = MINUTES[+q('min').value]; show(); };
  q('inc').oninput = () => { c.increment = SECONDS[+q('inc').value]; show(); };
  bg.querySelectorAll<HTMLButtonElement>('.pcolors button').forEach(b => { b.onclick = async () => {
    if (!(await h.mayReplace())) return;
    const color = b.dataset.c === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : b.dataset.c as 'w' | 'b', engineName = q('engine').selectedOptions[0].text;
    const book = c.book && !c.fromFen && hasBook(c.variant); let drawn = '';
    if (book) try { drawn = fullFen(c.variant, await drawPosition(c.variant, color, c.balance)); } catch (e: any) { q('error').textContent = e.message; return; }
    c.fen = ''; localStorage.setItem('ld.playSetup', JSON.stringify({ ...c, fromFen: false }));
    const fen = c.fromFen ? Position.fromFen(VARIANTS[c.variant], strip(q('fen').value.trim())).fen() : drawn;
    keepGame(new PlayGame({ variant: c.variant, fen, engine: c.engine, engineName, depth: c.depth, think: c.think, color, book: book ? c.balance : undefined, clock: c.timed ? { initial: c.minutes * 60, increment: c.increment } : null }));
    close(); h.start();
  }; });
  (bg.querySelector('.pclose') as HTMLElement).onclick = close;
  bg.onmousedown = e => { if (e.target === bg) close(); };
  document.addEventListener('keydown', key, true);
  if (c.fromFen) q('fen').value = now.fen;
  fillEngines(); show(); document.body.append(bg); q('engine').focus();
}

export interface PlayHooks { i18n: any; problem(text: string): Promise<boolean>; choose(title: string, text: string, options: string[]): Promise<number>; restart(): void; toast(text: string): void; analysis(ply: number): void; study: StudyLink }
/** The button "Add to study" after the game; add() also opens the study. */
export interface StudyLink { added(): boolean; add(): void; open(): void }

/** Shows the kept game in lidraughts' game screen, in place of the analysis board. */
export async function startPlay(kept: Kept, h: PlayHooks): Promise<RoundServer> {
  const game = PlayGame.restore(kept), box = document.querySelector('.content_box')!;
  box.innerHTML = '<main class="round"><div class="round__app"><p class="pwait"></p></div></main>';
  document.body.classList.add('play-mode');
  // the engine is ready before the clocks run
  while (game.playing) {
    box.querySelector('.pwait')!.textContent = 'Starting ' + game.setup.engineName + '…';
    const r = await window.api.playStart(game.setup.engine, game.setup.variant);
    if (!r.error) break;
    if (!(await h.problem(r.error))) game.end('aborted');
  }
  const li = window.lidraughts;
  li.sound = new Proxy({}, { get: (_t, k) => (k === 'speech' ? () => false : () => {}) }); // the app has no sounds
  li.socket = { getVersion: () => 0 };
  let api: any;
  const server = new RoundServer(game, { receive: (t, d) => api.socketReceive(t, d), problem: h.problem, choose: h.choose, restart: h.restart });
  window.ldRoundData = () => server.data(); window.ldPlayAnalysis = h.analysis; window.ldPlayStudy = h.study;
  api = roundApp({ data: server.data(), element: box.querySelector('.round__app') as HTMLElement, socketSend: server.send, i18n: { ...h.i18n, proposeATakeback: 'Take back your last move', giveNbSeconds: 'Give the engine %s seconds' }, onChange: () => {}, crosstableEl: null as any } as any);
  server.save(); server.begin();
  return server;
}
