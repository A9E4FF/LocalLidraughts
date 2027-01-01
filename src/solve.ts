// The "Solve" button of Lidraughts Frisian: for a 10x10 position with at most 4 pieces a side, a box on the analysis board
// says who wins with best play, or that it is a draw, and an arrow shows the first move. For a win the shortest winning
// line follows; if it is not found within the time limit, a winning line that may not be the shortest. The logic is core/solve.ts.
import { h } from 'snabbdom';
import { Position, VARIANTS, Move, Color } from '../core/rules';
import { solve, solvable, readRun, readLine, Solved, Run, Line, MOST } from '../core/solve';
import { uciOf, strip } from './treejson';

declare const window: any;

const TIMES: [number, string][] = [[60, '1 minute'], [300, '5 minutes'], [900, '15 minutes'], [3600, '1 hour']];

let ctrl: any, isOpen = false;
/** An answer, and for a win the line that goes with it. `noLine`: why there is none. */
interface Found extends Solved { line?: Line; noLine?: string }
const known = new Map<string, Found>(); // by position, for as long as the board is open
interface Work { fen: string; what: string; since: number; timer: any; stopped: boolean; line?: Line }
let work: Work | undefined;
let last: { fen: string; out: Found } | undefined; // an answer that is not kept: too hard or an error, so it can be tried again
/** The line in the box stays there while the board follows it. */
let kept: { root: any; path: string; fen: string } | undefined;

const limit = () => { const n = +(localStorage.getItem('ld.solveTime') || 0); return TIMES.some(t => t[0] === n) ? n : 300; };
const possible = () => ctrl.data.game.variant.key === 'frisian' && ctrl.showComputer() && !ctrl.isGamebook();
const shown = () => isOpen && possible() && !ctrl.retro && !ctrl.practice && !ctrl.gamebookPlay();
const position = (fen: string = ctrl.node.fen) => Position.fromFen(VARIANTS.frisian, strip(fen));
// the solver takes the pieces and the side to move, not the count of moves by a king
const plain = (p: Position) => p.fen().replace(/:K\d+,\d+,\d+,\d+$/, '');
const answer = (fen: string): Found | undefined => known.get(fen) || (last && last.fen === fen ? last.out : undefined);

/** What the box is about, and how many moves of its line are on the board. */
function look(): { fen: string; at: number } {
  if (kept && kept.root === ctrl.tree.root && ctrl.path.indexOf(kept.path) === 0) {
    const s = known.get(kept.fen), nodes = ctrl.nodeList, from = nodes.length - (ctrl.path.length - kept.path.length) / 2, played = nodes.slice(from);
    if (s && s.line && s.line.complete && position(nodes[from - 1].fen).fen() === kept.fen && played.length <= s.line.moves.length &&
        played.every((n: any, i: number) => n.uci === uciOf(s.line!.moves[i]))) return { fen: kept.fen, at: played.length };
  }
  const fen = position().fen(), s = known.get(fen);
  kept = s && s.line && s.line.complete ? { root: ctrl.tree.root, path: ctrl.path, fen } : undefined;
  return { fen, at: 0 };
}

async function ask(attacker: Color, pos: Position): Promise<Run> {
  const r = await window.api.solveRun('run', attacker === 'w' ? 0 : 1, plain(pos), limit());
  return r.error ? { answer: 'unknown', moves: [], error: r.error } : readRun(r.out);
}

function halt() {
  if (!work) return;
  work.stopped = true; clearInterval(work.timer); work = undefined;
  window.api.solveStop();
}

function begin(fen: string): Work {
  halt();
  return work = { fen, what: '', since: Date.now(), timer: setInterval(() => ctrl.redraw(), 1000), stopped: false };
}
function done(mine: Work) {
  clearInterval(mine.timer);
  if (work === mine) work = undefined;
  arrows(); ctrl.redraw();
}
const tell = (mine: Work, what: string) => { mine.what = what; mine.since = Date.now(); ctrl.redraw(); };

async function start() {
  const pos = position(), fen = pos.fen();
  if (!solvable(pos) || (work && work.fen === fen)) return;
  last = undefined;
  const mine = begin(fen);
  let out: Solved | undefined;
  try { out = await solve(pos, ask, what => tell(mine, what), () => mine.stopped); }
  catch (e: any) { console.log('solve failed', e); out = { verdict: 'hard', error: 'The solver could not be run.' }; }
  if (work !== mine || !out) return done(mine);
  if (out.verdict === 'hard') last = { fen, out }; else known.set(fen, out);
  if (out.verdict === 'w' || out.verdict === 'b') await findLine(mine, pos, out.verdict);
  done(mine);
}

/** The shortest winning line; if the time does not do for that, a line of the proof. */
async function findLine(mine: Work, pos: Position, winner: Color) {
  const s = known.get(mine.fen)!, side = winner === 'w' ? 0 : 1;
  s.noLine = undefined;
  let none: number | undefined, problem = '';
  for (const kind of ['shortest', 'line']) {
    const line: Line = mine.line = { moves: [], none };
    tell(mine, kind === 'shortest' ? 'Looking for the shortest win' : 'Looking for a winning line');
    const off = window.api.onSolveLine((text: string) => { if (work === mine) { readLine(line, pos, text); ctrl.redraw(); } });
    let r: any;
    try { r = await window.api.solveRun(kind, side, plain(pos), limit()); }
    catch (e: any) { console.log('solve failed', e); r = { error: 'The solver could not be run.' }; }
    finally { off(); }
    if (work !== mine) return;
    // the output as a whole, in case its last lines were still under way when it ended
    const all: Line = { moves: [] };
    String(r.out || '').split(/\r?\n/).forEach(text => readLine(all, pos, text));
    none = all.none === undefined ? none : all.none;
    if (all.complete) { s.line = { ...all, none, shortest: kind === 'shortest' && all.shortest }; s.best = s.line.moves[0]; return; }
    problem = r.error || (r.missing ? '' : 'No line was found within the time limit.');
  }
  s.noLine = problem || undefined;
}

/** "Look for the line" again, for a win that has none yet. */
async function again(fen: string) {
  const s = known.get(fen);
  if (!s || (s.verdict !== 'w' && s.verdict !== 'b')) return;
  const mine = begin(fen);
  await findLine(mine, position(), s.verdict);
  done(mine);
}

/** Plays the line on the board up to its move number `n`. The board gets its answers with a delay, as from a server. */
let playing = false;
async function play(moves: Move[], n: number) {
  if (playing || !kept) return;
  playing = true;
  try {
    const start = kept.path;
    ctrl.userJump(start);
    for (const m of moves.slice(0, n)) {
      const uci = uciOf(m), child = ctrl.node.children.find((c: any) => c.uci === uci), from = ctrl.path;
      if (child) ctrl.userJump(from + child.id);
      else {
        ctrl.playUci(uci);
        for (let i = 0; i < 100 && ctrl.path === from; i++) await new Promise(r => setTimeout(r, 20));
      }
      if (ctrl.node.uci !== uci) break;
    }
  } finally { playing = false; arrows(); ctrl.redraw(); }
}

function toggle() {
  isOpen = !shown();
  if (isOpen) { if (ctrl.retro) ctrl.toggleRetro(); if (ctrl.practice) ctrl.togglePractice(); start(); }
  else halt();
  arrows(); ctrl.redraw();
}
const arrows = () => ctrl.setAutoShapes();

// ---- view ----
const click = (f: () => void) => ({ insert: (vn: any) => { vn.elm.ldClick = f; vn.elm.addEventListener('click', () => vn.elm.ldClick()); }, update: (_: any, vn: any) => { vn.elm.ldClick = f; } });
const NAME = { w: 'White', b: 'Black' };
const button = (text: string, f: () => void) => h('button.ldsolvego', { key: text, hook: click(f) }, text);
const halves = (n: number) => n + (n === 1 ? ' half-move' : ' half-moves');

function lineView(pos: Position, line: Line, at: number) {
  let p = pos;
  return h('div.ldpv', { key: 'pv' + pos.fen() }, line.moves.map((m: Move, i) => {
    const san = p.san(m), white = p.turn === 'w'; p = p.play(m);
    return h('span', { key: i }, [
      white || !i ? h('index', Math.floor((ctrl.tree.nodeAtPath(kept!.path).ply + i) / 2) + 1 + (white ? '.' : '\u2026')) : null,
      h('a', { class: { active: i === at - 1 }, attrs: { title: 'Play the line up to here' }, hook: click(() => play(line.moves, i + 1)) }, window.ldAlg(san)),
    ]);
  }));
}

function progress(): any[] {
  const w = work!, none = w.line && w.line.none;
  return [
    h('p.ldsay.ldwork', w.what + (w.what.endsWith('?') ? ' ' : ': ') + (none ? 'none within ' + halves(none) + ', ' : '') + Math.round((Date.now() - w.since) / 1000) + ' s'),
    button('Stop', () => { halt(); ctrl.redraw(); }),
  ];
}

function verdict(fen: string, s: Found, at: number): any[] {
  const pos = position(fen), me = NAME[pos.turn], over = s.verdict === 'draw' ? 'Draw' : s.verdict === 'hard' ? 'Too hard' : NAME[s.verdict] + ' wins';
  const move = s.best ? window.ldAlg(pos.san(s.best)) : '';
  const line = s.line && s.line.complete ? s.line : undefined, n = line ? line.moves.length : 0;
  const said = s.error ? s.error
    : s.verdict === 'hard' && s.cannot ? NAME[s.cannot] + ' cannot win. Whether ' + NAME[s.cannot === 'w' ? 'b' : 'w'] + ' can was not settled within the time.'
    : s.verdict === 'hard' ? 'The solver did not find the answer within its time.'
    : s.verdict === 'draw' ? (move ? move + ' holds the draw.' : 'No move could be picked out in time.')
    : s.verdict === pos.turn ? (move ? move + ' wins.' : 'No move could be picked out in time.')
    : 'Every move of ' + me + ' loses.' + (line && line.shortest && move ? ' ' + move + ' holds out longest.' : '');
  const searching = work && work.fen === fen;
  return [
    s.error ? null : h('p.ldverdict', over),
    h('p.ldsay', said),
    (pos.km.w || pos.km.b) && s.verdict !== 'hard' ? h('p.ldnote', 'The solver does not count the moves that a king has already made in a row.') : null,
    line ? h('p.ldlen', line.shortest ? 'Shortest win: ' + halves(n) : 'A winning line of ' + halves(n) + ' (not proven shortest)') : null,
    line && !line.shortest && line.none ? h('p.ldnote', 'There is no win within ' + halves(line.none) + '.') : null,
    line ? lineView(pos, line, at) : null,
    ...(searching && (s.verdict === 'w' || s.verdict === 'b') ? progress() : []),
    !searching && (s.verdict === 'w' || s.verdict === 'b') && !(line && line.shortest) ? h('div', [
      s.noLine ? h('p.ldnote', s.noLine) : null,
      button(line ? 'Look for the shortest again' : 'Look for the line', () => again(fen)),
    ]) : null,
    s.verdict === 'hard' ? button('Try again', start) : null,
  ];
}

function body(): any[] {
  const { fen, at } = look(), s = answer(fen);
  if (s) return verdict(fen, s, at);
  if (work && work.fen === fen) return progress();
  const pos = position();
  if (!pos.legalMoves().length) return [h('p', 'The game is over.')];
  if (!solvable(pos)) return [h('p', `Solve works with at most ${MOST} pieces a side.`)];
  return [button('Solve this position', start)];
}

const timeView = () => h('label.ldtime', ['Time limit ', h('select', {
  hook: { insert: (vn: any) => { vn.elm.value = String(limit()); vn.elm.addEventListener('change', () => localStorage.setItem('ld.solveTime', vn.elm.value)); } },
}, TIMES.map(t => h('option', { attrs: { value: t[0] } }, t[1])))]);

function view() {
  if (!shown()) return null;
  return h('div.ldsolvebox.sub-box', [
    h('div.title', [h('span', 'Solve'), h('span.close', { attrs: { title: 'Close' }, hook: click(toggle) }, '\u00d7')]),
    h('div.body', [h('div', body()), timeView()]),
  ]);
}

/** The next move, for the arrow. */
function move(): string | undefined {
  if (!shown()) return;
  const { fen, at } = look(), s = answer(fen);
  const m: Move | undefined = s && (at ? s.line!.moves[at] : s.best);
  return m ? uciOf(m) : undefined;
}

export function install(analyse: any) {
  halt();
  ctrl = analyse.ctrl; isOpen = false; last = undefined; kept = undefined;
  window.ldSolve = { possible, shown, toggle, view, move };
}
