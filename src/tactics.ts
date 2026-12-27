// The tactics finder on the analysis board (Frisian only): a box with the combinations that the side to move has, and an
// arrow for the next move. The box keeps its lines while the board follows one of them. No engine is needed for that. With
// "Exchanges" it shows ordinary exchanges too, and the engine chosen for Frisian scores and sorts all lines. The finder itself is core/tactics.ts.
import { h } from 'snabbdom';
import { Position, VARIANTS, Move } from '../core/rules';
import { sameMove } from '../core/judge';
import { findMove } from '../core/report';
import { describe, findTactics, load, Tactic } from '../core/tactics';
import { evaluate, hubMove, hubPos, moveFromHub } from '../core/analysis';
import { evalOf } from './judge_port';
import { strip, uciOf } from './treejson';

declare const window: any;

const DEPTH = 14; // of the engine for each line; it puts 99 of 100 pairs in the order of depth 18, in about 0.1 s for all of them

let ctrl: any;
let isOpen = localStorage.getItem('ld.tactics') === '1', exchanges = localStorage.getItem('ld.exchanges') === '1', ready = false, broken = false;
/** What the engine says, scores for the side to move. `best`: its own choice in the position. */
interface Rated { engine: string; scores: Map<Tactic, number>; best?: Move; score?: number }
/** The lines in the box: where they start, which one the board follows, and how many of its moves have been played. */
interface Shown { root: any; path: string; fen: string; pos: Position; list: Tactic[]; pick: number; at: number; rated?: Rated; asked?: boolean; problem?: string }
let now: Shown | undefined;
const known = new Map<string, Rated & { list: Tactic[] }>(); // by engine and position, so that stepping back asks nothing again

const possible = () => ctrl.data.game.variant.key === 'frisian' && ctrl.showComputer() && !ctrl.isGamebook();
const shown = () => isOpen && possible() && !ctrl.retro && !ctrl.practice && !ctrl.gamebookPlay();

/** How many moves lead from the start of the lines to the node on the board, and in which line; undefined if it is somewhere else. */
function follows(s: Shown): { at: number; pick: number } | undefined {
  if (s.root !== ctrl.tree.root || ctrl.path.indexOf(s.path) !== 0) return;
  const nodes = ctrl.nodeList, from = nodes.length - (ctrl.path.length - s.path.length) / 2, played = nodes.slice(from);
  if (nodes[from - 1].fen !== s.fen) return;
  if (!played.length) return { at: 0, pick: 0 };
  const fits = (t?: Tactic) => !!t && played.length < t.line.length && played.every((n: any, i: number) => n.uci === uciOf(t.line[i]));
  const pick = fits(s.list[s.pick]) ? s.pick : s.list.findIndex(fits);
  return pick < 0 ? undefined : { at: played.length, pick };
}

function look(): Shown | undefined {
  if (!shown() || !ready) return;
  const on = now && follows(now);
  if (now && on) Object.assign(now, on);
  else {
    const node = ctrl.node, pos = Position.fromFen(VARIANTS.frisian, strip(node.fen)), all = findTactics(pos);
    now = { root: ctrl.tree.root, path: ctrl.path, fen: node.fen, pos, list: exchanges ? all : all.filter(t => !t.exchange), pick: 0, at: 0 };
  }
  if (exchanges && !now.asked && now.list.length) { now.asked = true; rate(now); }
  return now;
}

/** Lets the engine score every line and sorts them by that, best first. Without an engine the rough order stays. */
async function rate(s: Shown) {
  const engine = window.ldEngine('frisian');
  if (!engine) return;
  const id = [engine.id, s.fen].join('|'), old = known.get(id);
  const sort = (r: Rated) => {
    const picked = s.list[s.pick];
    s.list = s.list.slice().sort((a, b) => r.scores.get(b)! - r.scores.get(a)!);
    s.rated = r; s.pick = s.at ? s.list.indexOf(picked) : 0;
  };
  if (old) { s.list = old.list; return sort(old); }
  await new Promise(r => setTimeout(r, 150)); // the user may only be passing through
  const wanted = () => now === s && shown() && exchanges;
  try {
    const nodes = ctrl.tree.getNodeList(s.path), start = Position.fromFen(VARIANTS.frisian, strip(nodes[0].fen)), moves: string[] = [];
    let p = start;
    for (const n of nodes.slice(1)) { const m = findMove(p, n.uci); if (!m) return; moves.push(hubMove(m)); p = p.play(m); }
    const ask = (more: string[], depth: number) => evaluate(engine.id, 'frisian', hubPos(start), moves.concat(more), depth);
    const scores = new Map<Tactic, number>();
    for (const t of s.list) {
      if (!wanted()) { s.asked = false; return; }
      const r = s.pos.play(t.line[0]).legalMoves().length ? await ask([hubMove(t.line[0])], DEPTH) : { score: -100 };
      if (!r) throw new Error('it gave no score');
      scores.set(t, -r.score);
    }
    if (!wanted()) { s.asked = false; return; }
    const top = await ask([], DEPTH + 1), rated: Rated = { engine: engine.name, scores, best: top && top.pv[0] ? moveFromHub(s.pos, top.pv[0]) : undefined, score: top && top.score };
    known.set(id, { ...rated, list: s.list }); if (known.size > 500) known.delete(known.keys().next().value!);
    sort(rated);
  } catch (e: any) { console.log('exchanges not rated', e); s.problem = engine.name + ' could not sort the lines.'; }
  if (now === s) { arrows(); ctrl.redraw(); }
}

/** Plays a line on the board up to its move number `n`. The board gets its answers with a delay, as from a server. */
let playing = false;
async function play(s: Shown, t: Tactic, n: number) {
  if (playing) return;
  playing = true;
  try {
    ctrl.userJump(s.path);
    s.pick = s.list.indexOf(t);
    for (const m of t.line.slice(0, n)) {
      const uci = uciOf(m), child = ctrl.node.children.find((c: any) => c.uci === uci), from = ctrl.path;
      if (child) ctrl.userJump(from + child.id);
      else {
        ctrl.playUci(uci);
        for (let i = 0; i < 100 && ctrl.path === from; i++) await new Promise(r => setTimeout(r, 20));
      }
      if (ctrl.node.uci !== uci) break;
    }
  } finally { playing = false; ctrl.redraw(); }
}

function setExchanges(on: boolean) {
  exchanges = on; localStorage.setItem('ld.exchanges', on ? '1' : '0');
  if (now && now.at) ctrl.userJump(now.path); // the lines start there
  now = undefined; arrows(); ctrl.redraw();
}
function toggle() {
  isOpen = !shown();
  if (isOpen) { if (ctrl.retro) ctrl.toggleRetro(); if (ctrl.practice) ctrl.togglePractice(); }
  localStorage.setItem('ld.tactics', isOpen ? '1' : '0');
  start(); arrows(); ctrl.redraw();
}
const arrows = () => { if (ctrl.showAutoShapes()) ctrl.setAutoShapes(); };
function start() {
  if (ready || !isOpen) return;
  load().then(() => { ready = true; }, e => { broken = true; console.log('tactics finder not loaded', e); }).then(() => { arrows(); ctrl.redraw(); });
}

// ---- view ----
const click = (f: () => void) => ({ insert: (vn: any) => { vn.elm.ldClick = f; vn.elm.addEventListener('click', () => vn.elm.ldClick()); }, update: (_: any, vn: any) => { vn.elm.ldClick = f; } });
const NAME = { w: 'White', b: 'Black' };

const points = (s: Shown, x: number) => { // White's point of view, as everywhere in the app
  const w = s.pos.turn === 'w' ? x : -x;
  return Math.abs(w) > 80 ? (w > 0 ? '+W' : '\u2212W') : (w > 0 ? '+' : w < 0 ? '\u2212' : '') + Math.abs(w).toFixed(2);
};

/** What the engine thinks of a line: from the sorting, else from the live engine if it has looked at the position. */
function engineSays(s: Shown, t: Tactic): string {
  const r = s.rated;
  if (r && r.best) return ' ' + (sameMove(r.best, t.line[0]) ? `${r.engine} plays it too.` : `Best move for ${r.engine}: ${s.pos.san(r.best)} (${points(s, r.score!)}).`);
  const ev = evalOf(ctrl.tree.nodeAtPath(s.path)), text = ev && ev.pvs && ev.pvs[0] && ev.pvs[0].moves[0], best = text ? findMove(s.pos, text) : undefined;
  if (!best) return '';
  return ' ' + (sameMove(best, t.line[0]) ? `The engine plays it too (depth ${ev.depth}).` : `The engine prefers ${s.pos.san(best)} (depth ${ev.depth}).`);
}

function lineView(s: Shown, t: Tactic, picked: boolean) {
  let p = s.pos;
  const ply = ctrl.tree.nodeAtPath(s.path).ply, score = s.rated && s.rated.scores.get(t);
  return h('div.ldline', { key: s.path + uciOf(t.line[0]) + t.line[0].captured.join(), class: { picked } }, [
    score === undefined ? null : h('strong', points(s, score)),
    ...t.line.map((m: Move, i) => {
      const san = p.san(m), white = p.turn === 'w'; p = p.play(m);
      return h('span', { key: i }, [
        white || !i ? h('index', Math.floor((ply + i) / 2) + 1 + (white ? '.' : '\u2026')) : null,
        h('a', { class: { active: picked && i === s.at - 1 }, attrs: { title: 'Play the line up to here' }, hook: click(() => play(s, t, i + 1)) }, window.ldAlg(san)),
      ]);
    }),
  ]);
}

function body(): any[] {
  if (broken) return [h('p', 'The finder could not be started.')];
  const s = look();
  if (!s) return [h('p', '\u2026')];
  const me = NAME[s.pos.turn], legal = s.pos.legalMoves();
  if (!legal.length) return [h('p', 'The game is over.')];
  if (legal[0].captured.length) return [h('p', `${me} has to capture. The finder looks at positions without a capture.`)];
  if (!s.list.length) return [h('p', `No combination ${exchanges ? 'or exchange ' : ''}found for ${me}.`)];
  const t = s.list[s.pick], checked = t.wins || t.complete ? '' : ' Not every reply was followed to its end.';
  const engine = exchanges && !s.rated ? s.problem || (window.ldEngine('frisian') ? 'Sorting\u2026' : 'Roughly sorted: no engine is set up for Frisian.') : '';
  return [
    h('p.ldsay', describe(t, me, NAME[s.pos.turn === 'w' ? 'b' : 'w']) + checked + window.ldAlg(engineSays(s, t))),
    h('div.ldlines', s.list.map((x, i) => lineView(s, x, i === s.pick && s.list.length > 0))),
    engine ? h('p.ldsort', engine) : null,
  ];
}

function view() {
  if (!shown()) return null;
  return h('div.ldtacticsbox.sub-box', [
    h('div.title', [h('span', 'Tactics'), h('label', { attrs: { title: 'Show ordinary exchanges too. The engine scores all lines and puts the best first' } }, [
      h('input', { attrs: { type: 'checkbox', id: 'ld-exchanges' }, hook: { insert: (vn: any) => { vn.elm.checked = exchanges; vn.elm.addEventListener('change', () => { vn.elm.blur(); setExchanges(vn.elm.checked); }); } } }), 'Exchanges',
    ]), h('span.close', { attrs: { title: 'Close (t)' }, hook: click(toggle) }, '\u00d7')]),
    h('div.body', body()),
  ]);
}

/** The next move of the line, for the arrow. */
function move(): string | undefined {
  const s = look(), m = s && s.list[s.pick] && s.list[s.pick].line[s.at];
  return m ? [m.from, ...m.path].join(m.captured.length ? 'x' : '-') : undefined;
}

export function install(analyse: any) {
  ctrl = analyse.ctrl; now = undefined;
  window.ldTactics = { possible, shown, toggle, view, move };
  start();
}
