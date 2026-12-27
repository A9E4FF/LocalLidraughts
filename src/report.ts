// Game report: graph, accuracy, counts and reasons, made from the engine evaluations (evalOf in judge_port.ts: kept
// apart from the live engine, so a finished report only changes when the user asks for a new analysis). It is a view of
// the tree, so it always agrees with the move symbols (judge_port.ts). "Try again" uses lidraughts' own
// "Learn from your mistakes" (ui/analyse/src/retrospect), which asks window.ldReport for the faults.
import { h } from 'snabbdom';
import { Position, VARIANTS } from '../core/rules';
import { COLOR, SYMBOL } from '../core/judge';
import { isEndgame } from '../core/endgame';
import { accuracy, explain, findMove, Cls, FAULTS } from '../core/report';
import { evalOf, reportDepth, evaluated, judgeMove, whiteWin, countMoves, analyseGame, analysis, winnerOf } from './judge_port';
import { strip, nodeFor } from './treejson';

declare const window: any;

interface Row { node: any; parent: any; white: boolean; cls?: Cls; loss: number; forced: boolean; best: boolean }
interface Report { rows: (Row | undefined)[]; wins: (number | undefined)[]; missing: number }
const LABEL: Record<Cls, [string, string]> = { brilliant: ['brilliant move', 'brilliant moves'], good: ['good move', 'good moves'], inaccuracy: ['inaccuracy', 'inaccuracies'], mistake: ['mistake', 'mistakes'], blunder: ['blunder', 'blunders'] };
const ORDER: Cls[] = ['brilliant', 'good', 'inaccuracy', 'mistake', 'blunder'];
const STORE = 'ld.reports', KEEP = 10;

let ctrl: any;
let isOpen = localStorage.getItem('ld.report') === '1';
let startPly: number | undefined;

const variant = () => (VARIANTS as any)[ctrl.data.game.variant.key];
const posOf = (node: any) => Position.fromFen(variant(), strip(node.fen));
const lineOf = (node: any): string[] => {
  if (evaluated(node) !== node) return [node.children[0].uci].concat(lineOf(node.children[0])); // forced move
  const ev = evalOf(node);
  return ev && ev.pvs && ev.pvs[0] ? ev.pvs[0].moves : [];
};
const forcedWin = (node: any, white: boolean) => { // the engine sees a forced win for that side
  node = evaluated(node);
  if (node.dests === '') return winnerOf(node) === (white ? 'w' : 'b');
  const ev = evalOf(node), w = ev && ev.pvs && ev.pvs[0] && ev.pvs[0].win;
  return !!w && (w > 0) === white;
};

function rowFor(parent: any, node: any): Row | undefined {
  const a = whiteWin(parent), b = whiteWin(node);
  if (a === undefined || b === undefined) return;
  const white = parent.fen.charAt(0) === 'W';
  const pos = posOf(parent), best = lineOf(parent).length ? findMove(pos, lineOf(parent)[0]) : undefined;
  return {
    node, parent, white, cls: judgeMove(parent, node), loss: Math.max(0, white ? a - b : b - a), forced: countMoves(parent) === 1,
    best: !!best && nodeFor(pos, best, 0).fen === node.fen,
  };
}

/** The game stops here with one legal move left: engines give no evaluation for that. */
const cutOff = (node: any) => { const n = evaluated(node); return !evalOf(n) && !n.children[0] && countMoves(n) === 1; };

let cache: { key: string; root: any; report: Report } | undefined;
function report(): Report {
  const line = ctrl.mainline as any[];
  const key = line.map(n => { const ev = evalOf(n); return (n.uci || '') + (ev ? ev.depth + ',' + ev.pvs.length + ',' + (ev.pvs[0].win || ev.pvs[0].cp) : ''); }).join();
  if (cache && cache.key === key && cache.root === ctrl.tree.root) return cache.report;
  const rows = line.slice(1).map((n, i) => rowFor(line[i], n));
  const r = { rows, wins: line.map(whiteWin), missing: rows.filter((x, i) => !x && !cutOff(line[i]) && !cutOff(line[i + 1])).length };
  cache = { key, root: ctrl.tree.root, report: r };
  return r;
}

// ---- evaluations are kept, so a report is still there after the page or the app restarts ----
const shorten = (ev: any) => ({ ...ev, pvs: ev.pvs.map((p: any) => ({ ...p, moves: p.moves.slice(0, 12) })) });
function stored(): any[] { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch { return []; } }
function keep() {
  const line = ctrl.mainline as any[], start = ctrl.data.game.variant.key + '|' + line[0].fen, ucis = line.slice(1).map(n => n.uci);
  const mine = { start, ucis, evals: line.map(n => (evalOf(n) ? shorten(evalOf(n)) : null)) };
  const list = [mine].concat(stored().filter(x => x.start !== start || x.ucis.join() !== ucis.join())).slice(0, KEEP);
  try { localStorage.setItem(STORE, JSON.stringify(list)); } catch (e) { console.log('report not kept', e); }
}
let restoredFor: any;
function restore() {
  if (restoredFor === ctrl.tree.root) return;
  restoredFor = ctrl.tree.root;
  const line = ctrl.mainline as any[], start = ctrl.data.game.variant.key + '|' + line[0].fen;
  let best: any, common = 0;
  for (const s of stored()) {
    if (s.start !== start) continue;
    let n = 0;
    while (n < s.ucis.length && n + 1 < line.length && s.ucis[n] === line[n + 1].uci) n++;
    if (n > common) { common = n; best = s; }
  }
  if (best) for (let i = 0; i <= common; i++) {
    const ev = best.evals[i], n = line[i];
    if (n.rep === undefined) n.rep = ev || (countMoves(n) === 1 ? null : undefined);
    if (!n.ceval && ev) n.ceval = ev;
  }
}

// ---- actions ----
function jump(i: number) { ctrl.userJump(ctrl.mainline.slice(1, i + 1).map((n: any) => n.id).join('')); ctrl.redraw(); }
const here = () => (ctrl.onMainline ? ctrl.mainline.indexOf(ctrl.node) : ctrl.mainline.findIndex((n: any) => ctrl.nodeList.indexOf(n) < 0) - 1);
function next(match: (r: Row) => boolean) {
  const { rows } = report(), n = rows.length, from = Math.max(0, here());
  for (let k = 0; k < n; k++) { const i = (from + k) % n, r = rows[i]; if (r && match(r) && i + 1 !== from) return jump(i + 1); }
}
const isFault = (r: Row) => !!r.cls && FAULTS.indexOf(r.cls) >= 0;
function tryAgain(row: Row) {
  if (ctrl.retro) ctrl.toggleRetro();
  if (ctrl.bottomIsWhite() !== row.white) ctrl.flip();
  startPly = row.node.ply;
  ctrl.toggleRetro(); ctrl.redraw();
}
const shown = () => isOpen && !ctrl.retro && !ctrl.practice && !ctrl.explorer.enabled();
function setOpen(v: boolean) { isOpen = v; localStorage.setItem('ld.report', v ? '1' : '0'); }
function show() {
  if (ctrl.retro) ctrl.toggleRetro();
  if (ctrl.practice) ctrl.togglePractice();
  if (ctrl.explorer.enabled()) ctrl.toggleExplorer();
  setOpen(true);
}
function toggle() { if (shown()) setOpen(false); else show(); ctrl.redraw(); }

// ---- view ----
const click = (f: (e: MouseEvent) => void) => ({ insert: (vn: any) => { vn.elm.ldClick = f; vn.elm.addEventListener('click', (e: MouseEvent) => vn.elm.ldClick(e)); }, update: (_: any, vn: any) => { vn.elm.ldClick = f; } });
const button = (sel: string, text: string, f: () => void, title = '') => h('button.button' + sel, { attrs: { type: 'button', title }, hook: click(f) }, text);
const badge = (c: Cls) => h('span.ldsym', { attrs: { style: 'background:' + COLOR[c] } }, SYMBOL[c]);

function evalText(node: any): string {
  node = evaluated(node);
  const ev = evalOf(node), p = ev && ev.pvs && ev.pvs[0];
  if (!p) return '';
  return p.win ? (p.win > 0 ? '+' : '\u2212') + 'W' + Math.abs(p.win) : (p.cp > 0 ? '+' : p.cp < 0 ? '\u2212' : '') + (Math.abs(p.cp) / 100).toFixed(2);
}

/** What a fault costs, in the points of the evaluation that the player sees. */
function cost(parent: any, node: any): string | undefined {
  const a = evalOf(evaluated(parent)), b = evalOf(evaluated(node));
  if (!a || !b || a.pvs[0].cp === undefined || b.pvs[0].cp === undefined) return;
  return (Math.abs(a.pvs[0].cp - b.pvs[0].cp) / 100).toFixed(2) + ' points of the evaluation';
}

function card() {
  const node = ctrl.node, parent = ctrl.nodeList[ctrl.nodeList.length - 2];
  const row = parent && node.uci ? rowFor(parent, node) : undefined;
  const more = report().rows.some(r => r && isFault(r) && r.node !== node);
  let title = 'Start position', text = 'Click the graph, or go to the first mistake.';
  if (row) {
    const e = explain({
      before: posOf(parent), after: posOf(node), san: node.san, cls: row.cls, loss: row.loss, cost: cost(parent, node), chance: row.white ? whiteWin(node)! : 100 - whiteWin(node)!, best: lineOf(parent), reply: lineOf(node), second: evaluated(parent) === parent && evalOf(parent).pvs[1] ? evalOf(parent).pvs[1].moves : undefined,
      wonBefore: forcedWin(parent, row.white), wonAfter: forcedWin(node, row.white), lostAfter: forcedWin(node, !row.white),
    });
    title = e.title; text = e.text;
  } else if (parent) { title = node.san || ''; text = 'This move has not been analysed.'; }
  return h('div.ldcard', [
    h('div.ldwhy', [row && row.cls ? badge(row.cls) : null, h('div', [h('strong', window.ldAlg(title)), h('p', window.ldAlg(text))]), h('span.ldev', evalText(node))]),
    h('div.ldbtns', [
      more ? button('', 'Next mistake', () => next(isFault)) : null,
      row && isFault(row) && ctrl.onMainline && solution(parent, node) ? button('.button-empty', 'Try again', () => tryAgain(row), 'Find a better move yourself') : null,
    ]),
  ]);
}

function graph(r: Report) {
  const W = 400, H = 80, n = Math.max(1, r.wins.length - 1), x = (i: number) => Math.round(i / n * W * 10) / 10, y = (w: number) => Math.round((100 - w) / 100 * H * 10) / 10;
  const pts: string[] = [];
  r.wins.forEach((w, i) => { if (w !== undefined) pts.push(x(i) + ',' + y(w)); });
  const first = r.wins.findIndex(w => w !== undefined), last = r.wins.length - 1 - r.wins.slice().reverse().findIndex(w => w !== undefined);
  const at = here();
  const go = (e: MouseEvent) => { const b = (e.currentTarget as Element || e.target as Element).getBoundingClientRect(); jump(Math.max(0, Math.min(n, Math.round((e.clientX - b.left) / b.width * n)))); };
  return h('div.ldgraph', { attrs: { title: 'Click to go to a move' }, hook: click(go) }, [
    h('svg', { attrs: { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none' } }, pts.length ? [
      h('polygon', { attrs: { class: 'w', points: x(first) + ',' + H + ' ' + pts.join(' ') + ' ' + x(last) + ',' + H } }),
      h('line', { attrs: { class: 'mid', x1: 0, x2: W, y1: H / 2, y2: H / 2 } }),
      h('line', { attrs: { class: 'at', x1: x(Math.max(0, at)), x2: x(Math.max(0, at)), y1: 0, y2: H } }),
    ] : []),
    ...r.rows.map((row, i) => (row && isFault(row) ? h('i', { attrs: { style: 'left:' + x(i + 1) / W * 100 + '%;top:' + y(r.wins[i + 1]!) / H * 100 + '%;background:' + COLOR[row.cls!] } }) : null)),
  ]);
}

function players(r: Report) {
  const side = (white: boolean) => r.rows.filter(x => x && x.white === white) as Row[];
  const both = [side(true), side(false)];
  const free = both.map(s => s.filter(x => !x.forced)); // a move without a choice says nothing about the player
  const count = (s: Row[], c: Cls) => s.filter(x => x.cls === c).length;
  const cell = (i: number, c: Cls) => {
    const n = count(both[i], c);
    return h('td', n ? h('a', { attrs: { title: 'Go to the next one' }, hook: click(() => next(x => x.white === !i && x.cls === c)) }, '' + n) : h('span.zero', '0'));
  };
  const pct = (v: number | undefined) => (v === undefined ? '\u2013' : v.toFixed(0) + '%');
  const names = window.ldPlayers ? window.ldPlayers() : ['White', 'Black'];
  return h('table.ldplayers', [
    h('tr.head', [h('td', names[0]), h('th', ''), h('td', names[1])]),
    h('tr.acc', [h('td', pct(accuracy(free[0].map(x => x.loss)))), h('th', 'accuracy'), h('td', pct(accuracy(free[1].map(x => x.loss))))]),
    h('tr', [h('td', pct(free[0].length ? free[0].filter(x => x.best).length / free[0].length * 100 : undefined)), h('th', 'best moves'), h('td', pct(free[1].length ? free[1].filter(x => x.best).length / free[1].length * 100 : undefined))]),
    ...ORDER.map(c => h('tr', [cell(0, c), h('th', [badge(c), ' ' + LABEL[c][1]]), cell(1, c)])),
  ]);
}

function view() {
  if (!shown() || !ctrl.showComputer()) return null;
  const r = report(), moves = r.rows.length, engine = window.ldEngine(ctrl.data.game.variant.key), known = moves - r.missing;
  const start = (text: string) => button('.ldstart', text, () => { analyseGame(); });
  const body: any[] = [];
  if (analysis.running()) body.push(h('div.ldprogress', [h('div.bar', h('div', { attrs: { style: 'width:' + Math.round(analysis.done() * 100) + '%' } })), button('.button-empty', 'Stop', () => { analyseGame(); })]));
  else if (!moves) body.push(h('p.ldnote', 'Open or paste a game, then let the engine check every move.'));
  else if (!engine) body.push(h('p.ldnote', 'No engine is set up for this variant. Add one in the Engines window.'));
  else if (r.missing) body.push(h('div.ldnote', [h('span', known ? known + ' of ' + moves + ' moves are analysed.' : 'The engine checks every move and shows where the game was decided.'), start(known ? 'Analyse the rest' : 'Analyse game')]));
  if (known) body.push(card(), graph(r), players(r));
  if (moves && engine && !r.missing && !analysis.running()) {
    const depths = (some: any[]) => { const d = some.map(evalOf).filter((e: any) => e).map((e: any) => e.depth).sort((a: number, b: number) => a - b); return d[d.length >> 1]; };
    const late = ctrl.mainline.filter((n: any) => isEndgame(n.fen)), early = ctrl.mainline.filter((n: any) => !isEndgame(n.fen)), d = depths(early), e = depths(late);
    const text = !d ? (e ? 'Endgame analysed at depth ' + e : '') : 'Analysed at depth ' + d + (e > d ? ', endgame ' + e : '');
    body.push(h('div.ldagain', [h('span', { attrs: { title: 'The middle one of the depths reached. With fewer than 7 pieces per side the engine searches deeper, with fewer than 5 until it finds a win or its time is up.' } }, text), button('.button-empty.ldredo', 'Analyse again', () => { analyseGame(true); }, 'A new analysis at depth ' + reportDepth() + ', deeper in the endgame. This report stays until it is ready.')]));
  }
  return h('div.ldreportbox.sub-box', [
    h('div.title', [h('span', 'Game report'), h('span.close', { attrs: { title: 'Close' }, hook: click(toggle) }, '\u00d7')]),
    h('div.body', body),
  ]);
}

/** The engine's move in the position before a fault, as a tree node; nothing if that is the move played. */
function solution(parent: any, fault: any) {
  const p = posOf(parent), best = lineOf(parent).length ? findMove(p, lineOf(parent)[0]) : undefined;
  if (!best) return;
  const node = nodeFor(p, best, fault.ply);
  return node.fen === fault.fen ? undefined : node;
}

export function install(analyse: any) {
  ctrl = analyse.ctrl;
  analysis.finished = keep;
  const orig = ctrl.redraw;
  ctrl.redraw = () => { restore(); orig(); };
  window.ldReport = {
    view, shown, toggle, open: show, solution,
    analyse: () => { const r = report(); analyseGame(!analysis.running() && r.rows.length > 0 && !r.missing); }, // the menu entry: a complete report is made anew
    faults: (color: string) => report().rows.filter(r => r && isFault(r) && r.white === (color === 'white') && solution(r.parent, r.node)),
    accept: (parent: any, node: any) => { const r = rowFor(parent, node); return !!r && !isFault(r); },
    takeStartPly: () => { const p = startPly; startPly = undefined; return p; },
  };
}
