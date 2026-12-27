import { Position, Move, Variant } from './rules';
import { Game, Path } from './tree';

declare const window: any;

export interface EngineCfg {
  id: string;
  name: string;
  exe: string;
  cwd?: string;
  variants: Record<string, string>; // our variant key -> value of the engine's "variant" parameter
  params: Record<string, string>;
  enabled: boolean;
}

export interface Line {
  ms: number;       // score for the side to move at the analysed position, in men
  white: number;    // the same score from White's point of view
  depth?: number;
  pv: string[];     // moves in PDN notation, starting at the analysed position
}

export interface EngineState {
  cfg: EngineCfg;
  lines: Line[];
  depth?: number;
  nodes?: number;
  nps?: number;
  busy: boolean;
  error?: string;
}

export interface Options { depth: number; multipv: number } // depth 0 = until stopped

/**
 * Hub position string: side to move followed by one character per square. Altai draughts, for our own engine: Y and y are the biys, then
 * j or - for each side (may its biy still jump?) and, where there is one, the shatra that may not go back sideways as in the FEN.
 */
export function hubPos(pos: Position): string {
  let s = pos.turn === 'w' ? 'W' : 'B';
  for (let i = 1; i <= pos.geo.squares; i++) { const c = pos.board[i]; s += c === 'w+' ? 'Y' : c === 'b+' ? 'y' : c || 'e'; }
  if (pos.variant.full === 'altai') {
    const { w, b } = pos.altai;
    s += (w.jump ? 'j' : '-') + (b.jump ? 'j' : '-') + (w.at || b.at ? ':' + [w.at, w.back, b.at, b.back].join() : '');
  }
  if (pos.variant.shared) { const t = pos.taken; s += ':' + [t.w, t.b, t.last, t.late].join(); } // Artamonov's checkers, as in the FEN
  return s;
}

/**
 * Hub move text: "32-28" for quiet moves, "28x19x23" (from, to, captured pieces) for captures. In Altai draughts and
 * Artamonov's checkers a K at the end says that the piece was crowned on the way: `before`, the position before the move, is needed for that.
 */
export function hubMove(m: Move, before?: Position): string {
  if (!m.captured.length) return m.from + '-' + m.to;
  const crowned = before && (before.variant.full === 'altai' || before.variant.shared) && !m.king && before.crowns(m) && !before.crowns({ ...m, path: [m.to] });
  return [m.from, m.to].concat(m.captured).join('x') + (crowned ? 'K' : '');
}

export function moveFromHub(pos: Position, text: string): Move | undefined {
  const crowned = text.endsWith('K'), n = text.replace('K', '').split(/[-x]/).map(Number);
  if (n.length < 2 || n.some(x => !x)) return;
  const from = n[0], to = n[1], capt = n.slice(2).sort((a, b) => a - b).join(',');
  const fits = pos.legalMoves().filter(m => m.from === from && m.to === to && m.captured.slice().sort((a, b) => a - b).join(',') === capt);
  return fits.find(m => hubMove(m, pos).endsWith('K') === crowned) || fits[0];
}

function pvSan(pos: Position, hub: string[]): string[] {
  const out: string[] = [];
  let p = pos;
  for (const t of hub) {
    const m = moveFromHub(p, t);
    if (!m) break;
    out.push(p.san(m));
    p = p.play(m);
  }
  return out;
}

function uniqueMoves(pos: Position): Move[] {
  const seen = new Set<string>(), out: Move[] = [];
  for (const m of pos.legalMoves()) {
    const k = pos.moveKey(m);
    if (!seen.has(k)) { seen.add(k); out.push(m); }
  }
  return out;
}

let sidCounter = 0;
const handlers = new Map<number, (m: any) => void>();
let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  window.api.onEngineInfo((m: any) => { const h = handlers.get(m.sid); if (h) h(m); });
}

/** One search with an engine beside the live one: its last report (score in men for the side to move, depth), undefined if it gave none. */
export async function evaluate(engineId: string, variant: string, pos: string, moves: string[], depth: number): Promise<{ score: number; depth: number; pv: string[] } | undefined> {
  hook();
  const sid = ++sidCounter;
  let last: any, ended = () => {};
  const end = new Promise<void>(r => { ended = r; });
  handlers.set(sid, m => { if (m.end) ended(); else if (m.info.score !== undefined && !(m.info.rank > 1)) last = { score: m.info.score, depth: m.info.depth || 0, pv: m.info.pv || (last ? last.pv : []) }; });
  try {
    const res = await window.api.engineSearch({ sid, engineId, variant, pos, moves, depth, multipv: 1 });
    if (res.error) throw new Error(res.error);
    await end;
    return last;
  } finally { handlers.delete(sid); }
}

export interface Run { cancel(): void }

/**
 * Analyse the position at `path` with one engine. `onUpdate` is called whenever the state changes.
 * Engines with a multi-pv parameter (rún) report several lines themselves.  Engines without it (Scan) get "multi-line" analysis by searching every root move on its own.
 */
export function analyse(game: Game, path: Path, cfg: EngineCfg, opts: Options, onUpdate: (s: EngineState) => void): Run {
  hook();
  const state: EngineState = { cfg, lines: [], busy: true };
  let cancelled = false;
  const variant: Variant = game.variant;
  const root = game.position(path);
  const startPos = hubPos(Position.fromFen(variant, game.root.fen));
  const base = game.nodesAlong(path).slice(1).map((n, i) => hubMove(n.move!, game.position(path.slice(0, i))));
  const toWhite = (turn: 'w' | 'b', s: number) => (turn === 'w' ? s : -s);
  const emit = () => { if (!cancelled) onUpdate(state); };

  const search = async (moves: string[], depth: number, onInfo: (i: any) => void, multipv = 1) => {
    const sid = ++sidCounter;
    let ended = () => {};
    const end = new Promise<void>(r => { ended = r; });
    handlers.set(sid, m => { if (m.end) ended(); else if (!cancelled) onInfo(m.info); });
    try {
      const res = await window.api.engineSearch({ sid, engineId: cfg.id, variant: variant.key, pos: startPos, moves, depth: depth || 0, infinite: !depth, multipv });
      if (res.error && !cancelled) state.error = res.error;
      if (!res.error) await end;
      return res;
    } finally { handlers.delete(sid); }
  };

  const single = async () => {
    await search(base, opts.depth, i => {
      if (i.depth !== undefined) state.depth = i.depth;
      state.nodes = i.nodes; state.nps = i.nps;
      if (i.pv && i.score !== undefined) state.lines = [{ ms: i.score, white: toWhite(root.turn, i.score), depth: i.depth, pv: pvSan(root, i.pv) }];
      emit();
    });
  };

  // the engine reports blocks of lines, best first (rank 1, 2, ...)
  const native = async (count: number) => {
    let block: Line[] = [];
    await search(base, opts.depth, i => {
      if (!i.pv || i.score === undefined || !i.rank) return;
      if (i.rank === 1) block = [];
      block.push({ ms: i.score, white: toWhite(root.turn, i.score), depth: i.depth, pv: pvSan(root, i.pv) });
      if (block.length < count) return;
      state.lines = block; state.nodes = i.nodes; state.nps = i.nps;
      state.depth = Math.min(...block.map(l => l.depth || 0));
      emit();
    }, count);
  };

  const multi = async (moves: Move[]) => {
    const results = new Map<number, Line>();
    const passes = opts.depth ? [opts.depth] : [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 40];
    for (const d of passes) {
      state.depth = d;
      for (let i = 0; i < moves.length && !cancelled && !state.error; i++) {
        const m = moves[i], child = root.play(m);
        if (!child.legalMoves().length) { results.set(i, { ms: 100, white: toWhite(root.turn, 100), depth: d, pv: [root.san(m)] }); }
        else {
          let last: any = null;
          await search(base.concat(hubMove(m, root)), Math.max(1, d - 1), inf => { if (inf.score !== undefined) last = inf; if (inf.nodes) state.nodes = inf.nodes; });
          if (cancelled || state.error || !last) continue;
          const ms = -last.score;
          results.set(i, { ms, white: toWhite(root.turn, ms), depth: d, pv: [root.san(m)].concat(pvSan(child, last.pv || [])) });
        }
        state.lines = Array.from(results.values()).sort((a, b) => b.ms - a.ms).slice(0, opts.multipv);
        emit();
      }
      if (cancelled || state.error) break;
    }
  };

  (async () => {
    try {
      if (!root.legalMoves().length) { state.busy = false; emit(); return; }
      const moves = uniqueMoves(root);
      if (opts.multipv > 1 && moves.length > 1) {
        const has = await window.api.engineMultiPv(cfg.id, variant.key);
        if (cancelled) return;
        if (has) await native(Math.min(opts.multipv, moves.length)); else await multi(moves);
      } else await single();
    } catch (e: any) { state.error = e.message || String(e); }
    state.busy = false;
    emit();
  })();

  return { cancel() { cancelled = true; window.api.engineStop(cfg.id); } };
}
