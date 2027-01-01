// The line below the board in Frisian draughts 10x10, see core/chances.ts: which side is likely to be better in the endgame, and once
// both sides are down to 7 pieces the chances to win, draw and lose. It follows the score that is shown: the running
// engine's, or the game report's when the engine is off.
import { ENDGAME_MEN, endgameResult, endgameSides, percents } from '../core/chances';
import { pieceCount } from '../core/judge';
import { strip } from './treejson';
import { evaluated, winnerOf } from './judge_port';

declare const document: any;

const MIN_DEPTH = 6;
let on = localStorage.getItem('ld.chances') !== '0';

export const chances = { shown: () => on, toggle: () => { on = !on; localStorage.setItem('ld.chances', on ? '1' : '0'); } };

type Text = { label: string; parts: [string, number, string][] };

function describe(ctrl: any): Text | undefined {
  if (!on || ctrl.data.game.variant.key !== 'frisian' || !ctrl.showComputer() || ctrl.retro || ctrl.practice) return;
  const node = ctrl.node;
  if (!node) return;
  const fen = strip(node.fen), [white, black] = pieceCount(fen), endgame = Math.max(white, black) <= ENDGAME_MEN;
  const result = (w: number, d: number, l: number): Text => {
    const [a, b, c] = percents([w, d, l]);
    return { label: '', parts: [['White wins', a, 'white'], ['Draw', b, 'draw'], ['Black wins', c, 'black']] };
  };
  if (node.dests === '') { const w = winnerOf(node); return result(w === 'w' ? 1 : 0, w ? 0 : 1, w === 'b' ? 1 : 0); }
  const at = evaluated(node), ev = [at.ceval, at.rep].find((e: any) => e && e.depth >= MIN_DEPTH && e.pvs && e.pvs.length);
  if (!ev) return;
  const pv = ev.pvs[0];
  if (pv.win) return result(pv.win > 0 ? 1 : 0, 0, pv.win > 0 ? 0 : 1); // the engine has found the end
  const score = pv.cp / 100; // White's point of view, in men
  if (endgame) return result(...endgameResult(white + black, score));
  const [a, b, c] = percents(endgameSides(white + black, score));
  return { label: 'Endgame', parts: [['White better', a, 'white'], ['Equal', b, 'equal'], ['Black better', c, 'black']] };
}

export function updateChances(ctrl: any): void {
  const host = document.querySelector('.analyse__board'), t = host && describe(ctrl);
  let box = document.getElementById('ld-chances');
  if (!t) { if (box) box.remove(); return; }
  if (box && box.parentNode !== host) { box.remove(); box = null; }
  if (!box) { box = document.createElement('div'); box.id = 'ld-chances'; host.appendChild(box); }
  const key = JSON.stringify(t);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.title = t.label ? 'In lidraughts games from positions like this: how the endgame stood when both sides were first down to 7 pieces. A game won before that counts for its winner.'
    : 'How such endgames ended in games between players on lidraughts';
  box.textContent = '';
  const words = document.createElement('div'), bar = document.createElement('div');
  words.className = 'words'; bar.className = 'bar';
  words.textContent = (t.label ? t.label + ': ' : '') + t.parts.filter(p => p[0]).map(([name, p]) => `${name} ${p}%`).join('  ·  ');
  for (const [, p, cls] of t.parts) { const i = document.createElement('i'); i.className = cls; i.style.width = p + '%'; bar.appendChild(i); }
  box.appendChild(bar); box.appendChild(words);
}
