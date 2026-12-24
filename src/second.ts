// A second analysis panel: lets another engine look at the same position at the same time.
import { Position, VARIANTS } from '../core/rules';
import { Game } from '../core/tree';
import { analyse, EngineCfg, Run, EngineState } from '../core/analysis';

declare const window: any;
const $q = (id: string) => document.getElementById(id) as any;
const k2 = (n: number) => (n < 10 ? '0' + n : '' + n);

export function mountSecond(getEngines: () => EngineCfg[], getCtx: () => { ctrl: any; variantKey: string; strip: (f: string) => string; mainEngineId?: string }) {
  let run: Run | null = null, lastKey = '', timer: any = null;
  const panel = $q('ceval2'), sel = $q('c2eng'), on = $q('c2on'), out = $q('c2out');

  const linear = (): { game: Game; path: number[] } | null => {
    const { ctrl, variantKey, strip } = getCtx();
    const v = (VARIANTS as any)[variantKey];
    const nodes: any[] = ctrl.nodeList;
    const game = new Game(v, strip(ctrl.data.game.initialFen));
    let path: number[] = [];
    for (let i = 1; i < nodes.length; i++) {
      const pos = game.position(path), m = pos.legalMoves().find(x => k2(x.from) + x.path.map(k2).join('') === nodes[i].uci);
      if (!m) return null;
      path = game.addMove(path, m);
    }
    return { game, path };
  };

  const stop = () => { if (run) { run.cancel(); run = null; } };
  const render = (s: EngineState, depthWanted: number) => {
    const head = `<div class="c2head">${s.busy ? '…' : ''} depth ${s.depth ?? '-'}${depthWanted ? ' / ' + depthWanted : ''}${s.nodes ? ' · ' + Math.round(s.nodes / 1000) + 'k nodes' : ''}</div>`;
    const err = s.error ? `<div class="c2err">${s.error.replace(/</g, '&lt;')}</div>` : '';
    out.innerHTML = head + err + s.lines.map(l => {
      const sc = (l.white > 0 ? '+' : '') + l.white.toFixed(2);
      return `<div class="c2line"><b>${sc}</b> ${window.ldAlg(l.pv.slice(0, 12).join(' '))}</div>`;
    }).join('');
  };
  const refresh = () => {
    if (!on.checked || panel.style.display === 'none') { stop(); lastKey = ''; return; }
    const cfg = getEngines().find(e => e.id === sel.value);
    if (!cfg) return;
    const ctx = getCtx(), node = ctx.ctrl.node;
    const depth = +$q('c2depth').value || 16, lines = +$q('c2lines').value || 1;
    const key = [node.fen, cfg.id, depth, lines, ctx.variantKey].join('|');
    if (key === lastKey) return;
    lastKey = key; stop();
    const lin = linear();
    if (!lin) return;
    out.innerHTML = '<div class="c2head">starting…</div>';
    run = analyse(lin.game, lin.path, cfg, { depth, multipv: lines }, st => render(st, depth));
  };

  const fill = () => {
    const { variantKey, mainEngineId } = getCtx();
    const list = getEngines().filter(e => e.enabled !== false && e.variants && e.variants[variantKey]);
    const keep = localStorage.getItem('ld.engine2.' + variantKey);
    sel.innerHTML = list.map(e => `<option value="${e.id}">${e.name}</option>`).join('');
    const other = list.find(e => e.id !== mainEngineId);
    sel.value = (list.find(e => e.id === keep) || other || list[0] || { id: '' }).id;
  };
  sel.onchange = () => { localStorage.setItem('ld.engine2.' + getCtx().variantKey, sel.value); lastKey = ''; refresh(); };
  ['c2depth', 'c2lines'].forEach(id => { $q(id).onchange = () => { lastKey = ''; refresh(); }; });
  on.onchange = () => { if (!on.checked) { stop(); out.innerHTML = ''; } refresh(); };
  $q('c2close').onclick = () => { stop(); panel.style.display = 'none'; document.body.classList.remove('has-ceval2'); };
  $q('tb-second').onclick = () => { fill(); panel.style.display = 'block'; document.body.classList.add('has-ceval2'); on.checked = true; lastKey = ''; refresh(); };
  timer = setInterval(refresh, 300);
  window.addEventListener('beforeunload', () => { stop(); clearInterval(timer); });
}
