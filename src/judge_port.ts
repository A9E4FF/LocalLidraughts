import { takenOf } from '../ui/draughtsground/src/fen';
import { fullPos } from 'draughtsground/full';
// Move symbols for the ported lidraughts UI: judges every move of the game tree from the engine evaluations the
// live engine panel stores in node.ceval, writes the result into node.glyphs (so the real move list shows the
// symbols), draws a badge on the destination square and offers "Analyse game" which steps through the mainline
// so that all moves get an evaluation. Best-move arrows are the UI's own (ctrl.showAutoShapes, key "a").
//
// Hooks used (all on the object passed to install()):
//   analyse.ctrl            lidraughts AnalyseCtrl: tree, path, node, userJump, ceval, redraw
//   node.rep                the evaluation a game report was made from (evalOf). It stays when the live engine clears or
//                           replaces node.ceval (another depth, more lines); only "Analyse" writes it. null: forced move
//   node.ceval              client eval of a node: pvs[i].cp / .win (white's point of view, centi-men), depth
//   node.glyphs             [{id, symbol, name}] shown by the real move list; ours carry auto: true
//   '.analyse__board'       container for the badge overlay
import { winPct as winPctOf, winK, mostMen, ONLY_GAP, STILL_ALIVE, COLOR, Judgement, praise, sameMove, lidraughtsFault, Score } from '../core/judge';
import { findMove, lengthOf } from '../core/report';
import { agree, enough, isEndgame, searchPlan } from '../core/endgame';
import { Position, VARIANTS } from '../core/rules';
import { strip } from './treejson';
import { chances, updateChances } from './chances';

declare const window: any;
declare const document: any;

const GLYPH: Record<Judgement, [number, string, string]> = {
  brilliant: [3, '!!', 'Brilliant move'],
  good: [1, '!', 'Good move'],
  inaccuracy: [6, '?!', 'Dubious move'],
  mistake: [2, '?', 'Mistake'],
  blunder: [4, '??', 'Blunder'],
};
const ID_TO_CLS: Record<number, Judgement | 'interesting'> = { 3: 'brilliant', 1: 'good', 6: 'inaccuracy', 2: 'mistake', 4: 'blunder', 5: 'interesting' };
const BADGE: Record<string, [string, string]> = { interesting: ['!?', '#9b59b6'] }; // manual annotation only, purple
const FRISIAN = { onlyGap: 40, onlyGapWin: 10 }; // for "!" in Frisian: hundredths of a man, and win percentage: no "!" when two moves win
const MIN_DEPTH = 6;

let symbols = localStorage.getItem('ld.symbols') !== '0';
let ctrl: any;
let running = false, stopRequested = false, progress = '', done = 0;
export const analysis = { running: () => running, done: () => done, finished: () => {} };

// white's point of view, in men
function men(pv: any): number {
  const most = mostMen(ctrl.data.game.variant.key);
  if (pv.win) return ((most + 11 - Math.min(10, Math.abs(pv.win))) * (pv.win > 0 ? 1 : -1));
  return Math.max(-most, Math.min(most, pv.cp / 100));
}
const winPct = (x: number) => winPctOf(x, winK(ctrl.data.game.variant.key));

/** The evaluation that symbols and report use: the report's own if there is one, else the live one. */
export const evalOf = (node: any): any => (node.rep !== undefined ? node.rep : node.ceval);

/** The node whose evaluation counts for `node`: engines stop at once when there is only one legal move, then it is the next node's. */
export function evaluated(node: any): any {
  const ev = evalOf(node);
  if (ev && ev.depth >= MIN_DEPTH && ev.pvs && ev.pvs.length) return node;
  return node.dests !== '' && node.children[0] && countMoves(node) === 1 ? evaluated(node.children[0]) : node;
}

/** Who has won at the end of the game, undefined for a draw. */
export const winnerOf = (node: any) => Position.fromFen((VARIANTS as any)[ctrl.data.game.variant.key], strip(node.fen)).winner();

/** White's winning chances (0..100) in a position, from its evaluation. A side without moves has lost. */
export function whiteWin(node: any): number | undefined {
  node = evaluated(node);
  const ev = evalOf(node);
  if (node.dests === '') { const w = winnerOf(node); return w === 'w' ? 100 : w === 'b' ? 0 : 50; }
  if (!ev || ev.depth < MIN_DEPTH || !ev.pvs || !ev.pvs.length) return;
  return winPct(men(ev.pvs[0]));
}

const parents = new WeakMap<object, any>(); // node -> the node before it, filled by applyGlyphs
const praised = new WeakMap<object, { key: string; cls: 'brilliant' | 'good' | undefined }>(); // it is asked at every redraw

/** "!!" or "!" for a move that scored as the only good one, see core/judge.ts. */
function praiseFor(parent: any, child: any): 'brilliant' | 'good' | undefined {
  const after = evalOf(child), line = evalOf(parent).pvs[0].moves || [], reply = (after && after.pvs && after.pvs[0] && after.pvs[0].moves) || [];
  const key = [parent.fen, child.uci, line.join(), reply.join()].join('|');
  const old = praised.get(child);
  if (old && old.key === key) return old.cls;
  const p = Position.fromFen((VARIANTS as any)[ctrl.data.game.variant.key], strip(parent.fen));
  const best = line[0] ? findMove(p, line[0]) : undefined, played = findMove(p, child.uci);
  const cls = best && played && sameMove(best, played) ? praise(p, played, lengthOf(p, played, line, reply)) : undefined;
  praised.set(child, { key, cls });
  return cls;
}

/** Is the move the one the engine would play? Start and end square count, as on lidraughts. */
function isBest(parent: any, child: any, pv: any): boolean {
  const text = pv.moves && pv.moves[0];
  if (!text) return false;
  const p = Position.fromFen((VARIANTS as any)[ctrl.data.game.variant.key], strip(parent.fen)), best = findMove(p, text), played = findMove(p, child.uci);
  return !!best && !!played && best.from === played.from && best.to === played.to;
}

/** A combination gets its symbol once, at the move that starts it: as long as the opponent only captures, it goes on. */
function goesOn(parent: any): boolean {
  let reply = parent;
  while (reply && reply.san && reply.san.indexOf('x') > 0) {
    const own = parents.get(reply), before = own && parents.get(own);
    if (!before) return false;
    const cls = judgeAlone(before, own);
    if (cls === 'brilliant' || cls === 'good') return true;
    reply = before;
  }
  return false;
}

/** Judge the move leading from `parent` to `child` using their client evals. */
export function judgeMove(parent: any, child: any): Judgement | undefined {
  const cls = judgeAlone(parent, child);
  return (cls === 'brilliant' || cls === 'good') && goesOn(parent) ? undefined : cls;
}

function judgeAlone(parent: any, child: any): Judgement | undefined {
  const pe = evalOf(parent);
  if (!pe || pe.depth < MIN_DEPTH || !pe.pvs || !pe.pvs.length || !child.uci) return;
  const mover = parent.fen.charAt(0) === 'W' ? 1 : -1; // sign to turn white's point of view into the mover's
  const scoreOf = (pv: any): Score => (pv.win ? { win: mover * pv.win } : { cp: mover * pv.cp });
  const top = pe.pvs.reduce((a: any, b: any) => (mover * men(b) > mover * men(a) ? b : a));
  const scores = pe.pvs.map((pv: any) => mover * men(pv)).sort((a: number, b: number) => b - a);
  let after: number, score: Score;
  const end = evaluated(child), ce = evalOf(end);
  if (ce && ce.depth >= MIN_DEPTH && ce.pvs && ce.pvs.length) { after = mover * men(ce.pvs[0]); score = scoreOf(ce.pvs[0]); }
  else if (end.dests === '') { const w = winnerOf(end), sign = !w ? 0 : (w === 'w') === (mover === 1) ? 1 : -1; after = sign * mostMen(ctrl.data.game.variant.key); score = sign ? { win: sign } : { cp: 0 }; } // the side to move has no move left
  else return;
  const fault = lidraughtsFault(scoreOf(top), score);
  if (fault) { if (!isBest(parent, child, top)) return fault; } // the engine's own move is never blamed, as on lidraughts
  const sure = Math.min(scores[0], after); // the search one move later must still find the move that much better
  if (scores.length < 2 || winPct(after) < STILL_ALIVE) return;
  const gap = winPct(sure) - winPct(scores[1]);
  if (ctrl.data.game.variant.key === 'frisian' ? (sure - scores[1]) * 100 >= FRISIAN.onlyGap && gap >= FRISIAN.onlyGapWin : gap >= ONLY_GAP) return praiseFor(parent, child);
}

const isAuto = (g: any) => !!g.auto;

/** Write the judgements of the whole tree into node.glyphs. Returns true if anything changed. */
function applyGlyphs(): boolean {
  let changed = false;
  const walk = (parent: any) => {
    for (const child of parent.children) {
      parents.set(child, parent);
      const own = (child.glyphs || []).filter((g: any) => !isAuto(g));
      const cls = symbols && !own.length ? judgeMove(parent, child) : undefined;
      const old = (child.glyphs || []).find(isAuto);
      if ((old ? old.id : 0) !== (cls ? GLYPH[cls][0] : 0)) {
        changed = true;
        if (cls) child.glyphs = [{ id: GLYPH[cls][0], symbol: GLYPH[cls][1], name: GLYPH[cls][2], auto: true }];
        else if (own.length) child.glyphs = own; else delete child.glyphs;
      }
      walk(child);
    }
  };
  walk(ctrl.tree.root);
  return changed;
}

// ---- badge on the destination square of the current move ----
function squareOf(n: number, size: number): [number, number] {
  const per = size / 2, row = Math.floor((n - 1) / per), i = (n - 1) % per;
  return [row, 2 * i + (row % 2 === 0 ? 1 : 0)];
}

function updateBadge() {
  const host = document.querySelector('.analyse__board'), board = host && host.querySelector('cg-board');
  let ov = document.getElementById('ld-badges');
  if (ov && ov.parentNode !== host) { ov.remove(); ov = null; }
  if (!host || !board) return;
  if (!ov) { ov = document.createElement('div'); ov.id = 'ld-badges'; host.appendChild(ov); }
  ov.textContent = '';
  const node = ctrl.node, g = node && node.glyphs && node.glyphs.find((x: any) => ID_TO_CLS[x.id]);
  if (!symbols || !g || !node.uci) return;
  const cls = ID_TO_CLS[g.id] as any, to = parseInt(node.uci.slice(-2), 10);
  const dims = ctrl.data.game.variant.board.size, size = dims[0], rows = dims[1], at = fullPos(to, dims);
  let [row, col] = dims[2] ? [at[1] - 1, at[0] - 1] : squareOf(to, size);
  if (ctrl.getOrientation() === 'black') { row = rows - 1 - row; col = size - 1 - col; }
  const hr = host.getBoundingClientRect(), br = board.getBoundingClientRect();
  Object.assign(ov.style, { left: br.left - hr.left + 'px', top: br.top - hr.top + 'px', width: br.width + 'px', height: br.height + 'px' });
  const b = document.createElement('div');
  b.className = 'ld-badge';
  b.textContent = BADGE[cls] ? BADGE[cls][0] : GLYPH[cls as Judgement][1];
  b.style.background = BADGE[cls] ? BADGE[cls][1] : COLOR[cls as Judgement];
  b.style.left = (col + 1) / size * 100 + '%';
  b.style.top = row / rows * 100 + '%';
  b.style.width = 46 / size + '%';
  b.style.fontSize = 100 / size * 0.32 + 'cqw';
  ov.appendChild(b);
}

// ---- Analyse game: visit every mainline position and wait until the live engine has evaluated it ----
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** The depth a report is made with: "Game review depth" in the menu. Until that is set, the analysis depth, within reason. */
export const reportDepth = () => parseInt(localStorage.getItem('ld.reviewDepth') || '') ||
  Math.min(ctrl.ceval.effectiveMaxDepth() >= 99 ? 12 : ctrl.ceval.effectiveMaxDepth(), 18);
const setReportDepth = (v: number) => { localStorage.setItem('ld.reviewDepth', '' + v); ctrl.redraw(); };

let wanted = 0; // depth for the position the report is at, 0 when no report is being made

/** Makes the evaluations along the game agree about forced wins, see core/endgame.ts. */
function settleWins(nodes: any[]) {
  const v = (VARIANTS as any)[ctrl.data.game.variant.key], played = (i: number) => nodes[i + 1] && nodes[i + 1].uci as string;
  const is = (i: number, text: string) => {
    if (!played(i)) return false;
    const p = Position.fromFen(v, strip(nodes[i].fen)), a = findMove(p, text), b = findMove(p, played(i));
    return !!a && !!b && sameMove(a, b);
  };
  const text = (i: number) => (played(i).match(/\d\d/g) || []).join(nodes[i + 1].san.indexOf('x') > 0 ? 'x' : '-');
  agree(nodes.map(n => ({ white: n.fen.charAt(0) === 'W', ev: n.rep })), is, text).forEach((ev, i) => { if (ev && ev !== nodes[i].rep) nodes[i].rep = ev; });
}

/** Analyses the moves that have no report evaluation yet; `again`: all moves anew, the old report stays until that is complete. */
export async function analyseGame(again = false) {
  if (running) { stopRequested = true; return; }
  const c = ctrl;
  if (!c.showComputer || !c.showComputer()) return;
  if (!c.ceval.enabled()) c.toggleCeval();
  if (!c.ceval.enabled()) return;
  const oneLine = parseInt(c.ceval.multiPv()) < 2;
  if (oneLine) c.cevalSetMultiPv(2); // second best move is needed for the "good move" and "brilliant" ratings
  running = true; stopRequested = false;
  const home = c.path, root = c.tree.root;
  const base = reportDepth(), fresh = new Map<any, any>();
  const paths: string[] = [''];
  let n = c.tree.root, p = '';
  while (n.children.length) { n = n.children[0]; p += n.id; paths.push(p); }
  const go = (q: string) => (c.path === q ? c.startCeval() : c.userJump(q)); // a jump starts the engine too
  c.ceval.stop();
  if (again) { for (const q of paths) c.tree.nodeAtPath(q).ceval = undefined; }
  const isDone = (node: any) => node.dests === '' || (!again && (node.rep || (node.rep === null && countMoves(node) === 1)));
  // the endgame goes from the last position back: what the engine finds there is still in its memory one move earlier
  const all = paths.map((_, i) => i), late = all.filter(i => isEndgame(c.tree.nodeAtPath(paths[i]).fen));
  const order = all.filter(i => !late.includes(i)).concat(late.reverse());
  let spent = 0; // ms on positions where the engine looks for a win
  for (let k = 0; k < order.length && !stopRequested; k++) {
    const i = order[k];
    progress = 'Stop ' + k + '/' + order.length; done = k / order.length; ctrl.redraw();
    const node = c.tree.nodeAtPath(paths[i]);
    if (isDone(node)) continue;
    const plan = searchPlan(node.fen, base, spent);
    wanted = plan.depth;
    go(paths[i]); c.redraw();
    const t0 = Date.now(); let busy = t0;
    while (!stopRequested && Date.now() - t0 < 90000) {
      const ev = node.ceval;
      if (ev && ev.depth >= MIN_DEPTH && ev.pvs.length >= Math.min(2, countMoves(node)) && enough(plan, ev)) break;
      if (ev && ev.depth >= base && Date.now() - t0 >= plan.ms) break;
      if (c.ceval.isComputing()) busy = Date.now(); else if (Date.now() - busy > 1500) break; // it has finished, however deep it got
      if (!ev && Date.now() - t0 > 20000) { window.alert('The engine does not answer. Check it in the Engines window.'); stopRequested = true; break; }
      if (c.tree.root !== root) stopRequested = true; // another chapter was opened
      else if (c.path !== paths[i]) c.userJump(paths[i]); // the user clicked another move meanwhile
      await sleep(120);
    }
    if (plan.untilWin) spent += Date.now() - t0;
    if (stopRequested) break;
    const rep = node.ceval || (countMoves(node) === 1 ? null : undefined);
    if (again) fresh.set(node, rep); else node.rep = rep;
  }
  running = false; progress = ''; wanted = 0;
  c.ceval.stop(); // a search that was still going on had the depth of the report
  if (oneLine && parseInt(c.ceval.multiPv()) === 2) c.ceval.multiPv(1); // the setting is the user's
  if (!stopRequested && c.tree.root === root) {
    for (const [node, rep] of fresh) node.rep = rep;
    settleWins(paths.map(q => c.tree.nodeAtPath(q)));
    go(home); analysis.finished();
  } else c.startCeval();
  stopRequested = false; c.redraw();
}

export function countMoves(node: any): number {
  const d = typeof node.destsUci !== 'undefined' && node.destsUci ? node.destsUci.length : (node.dests || '').split(' ').filter((s: string) => s && s[0] !== '#').reduce((a: number, s: string) => a + s.length - 1, 0);
  return d;
}

/** Artamonov's checkers: below the board, how many pieces each side has taken. That decides the game and cannot be seen on the board. */
function updateTaken() {
  const host = document.querySelector('.analyse__board'), t = ctrl.node && takenOf(ctrl.node.fen);
  let line = document.getElementById('ld-taken');
  if (!t || !host) { if (line) line.remove(); return; }
  if (!line || line.parentNode !== host) { if (line) line.remove(); line = document.createElement('div'); line.id = 'ld-taken'; host.appendChild(line); }
  line.textContent = `Pieces taken: White ${t[0]}, Black ${t[1]}`;
}

// ---- controls live in the analysis menu of the real UI (ui/analyse/src/actionMenu.ts) ----
function toggleSymbols() {
  symbols = !symbols; localStorage.setItem('ld.symbols', symbols ? '1' : '0');
  applyGlyphs(); ctrl.redraw();
}

export function install(analyse: any): void {
  ctrl = analyse.ctrl;
  if (!ctrl) return;
  const orig = ctrl.redraw;
  ctrl.redraw = () => { applyGlyphs(); orig(); updateBadge(); updateTaken(); updateChances(ctrl); };
  window.ldChances = chances;
  window.ldSearchDepth = () => wanted;
  window.ldJudge = { symbols: () => symbols, toggleSymbols, analyseGame, running: () => running, progress: () => progress, depth: reportDepth, setDepth: setReportDepth };
  window.addEventListener('resize', updateBadge);
  applyGlyphs(); updateBadge(); updateTaken(); updateChances(ctrl);
}
