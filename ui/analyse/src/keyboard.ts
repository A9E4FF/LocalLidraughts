import * as control from './control';
import AnalyseCtrl from './ctrl';
import { spinner } from './util';
import { modal } from './modal';
import { h } from 'snabbdom'
import { VNode } from 'snabbdom/vnode'

const preventing = (f: () => void) => (e: MouseEvent) => {
  e.preventDefault();
  f();
}

export function bind(ctrl: AnalyseCtrl): void {
  if (!window.Mousetrap) return;
  const kbd = window.Mousetrap;
  kbd.bind(['left', 'j'], preventing(function () {
    control.prev(ctrl);
    ctrl.redraw();
  }));
  kbd.bind(['shift+left', 'shift+j', 'h'], preventing(function () {
    control.exitVariation(ctrl);
    ctrl.redraw();
  }));
  kbd.bind(['right', 'k'], preventing(function () {
    if (!ctrl.fork.proceed()) control.next(ctrl);
    ctrl.redraw();
  }));
  kbd.bind(['shift+right', 'shift+k'], preventing(function () {
    control.enterVariation(ctrl);
    ctrl.redraw();
  }));
  kbd.bind(['up', '0'], preventing(function() {
    if (!ctrl.fork.prev()) control.first(ctrl);
    ctrl.redraw();
  }));
  kbd.bind(['down', '$'], preventing(function() {
    if (!ctrl.fork.next()) control.last(ctrl);
    ctrl.redraw();
  }));
  kbd.bind('shift+c', preventing(function () {
    ctrl.showComments = !ctrl.showComments;
    ctrl.autoScroll();
    ctrl.redraw();
  }));
  kbd.bind('shift+i', preventing(function () {
    ctrl.treeView.toggle();
    ctrl.redraw();
  }));
  kbd.bind('z', preventing(function() {
    ctrl.toggleComputer();
    ctrl.redraw();
  }));

  if (ctrl.embed) return;

  for (let i = 1; i < 10; i++) {
    kbd.bind('ctrl+' + i, preventing(function() {
      ctrl.setBookmark(i);
    }));
    kbd.bind('' + i, preventing(function() {
      ctrl.restoreBookmark(i);
    }));
  }
  kbd.bind('q', preventing(function() {
    ctrl.setBookmark(1);
  }));
  kbd.bind('o', preventing(function() {
    ctrl.jumpToCurrentPath();
  }));

  kbd.bind('space', preventing(function() {
    const gb = ctrl.gamebookPlay();
    if (gb) gb.onSpace();
    else if (ctrl.studyPractice) return;
    else if (ctrl.ceval.enabled()) ctrl.playBestMove();
    else ctrl.toggleCeval();
  }));

  if (ctrl.studyPractice) return;

  kbd.bind('f', preventing(ctrl.flip));
  kbd.bind('?', preventing(function () {
    ctrl.keyboardHelp = !ctrl.keyboardHelp;
    ctrl.redraw();
  }));
  kbd.bind('l', preventing(ctrl.toggleCeval));
  kbd.bind('a', preventing(function () {
    ctrl.toggleAutoShapes(!ctrl.showAutoShapes());
    ctrl.redraw();
  }));
  kbd.bind('x', preventing(ctrl.toggleThreatMode));
  kbd.bind('r', preventing(() => { const r = (window as any).ldReport; if (r) r.toggle(); }));
  kbd.bind('t', preventing(() => { const t = (window as any).ldTactics; if (t && t.possible()) t.toggle(); }));
  kbd.bind('e', preventing(function () {
      ctrl.toggleExplorer();
      ctrl.redraw();
  }));
  if (ctrl.study) {
    const keyToMousedown = (key: string, selector: string) => {
      kbd.bind(key, preventing(function () {
        $(selector).each(function (this: HTMLElement) {
          window.lidraughts.dispatchEvent(this, 'mousedown');
        });
      }));
    };
    keyToMousedown('d', '.study__buttons .comments');
    keyToMousedown('g', '.study__buttons .glyphs');
  }
}

const HELP: [string, string][] = [
  ['\u2190 / \u2192', 'Previous / next move'], ['\u2191 / \u2193', 'First / last move'], ['shift+\u2190 / shift+\u2192', 'Leave / enter a variation'],
  ['l', 'Engine on or off'], ['space', 'Engine on, then play its best move'], ['a', 'Best-move arrows'], ['x', 'Show the threat'], ['z', 'All computer analysis on or off'],
  ['r', 'Game report'], ['e', 'Opening explorer'], ['t', 'Tactics finder (Frisian)'], ['f', 'Flip the board'], ['shift+c', 'Comments on or off'], ['shift+i', 'Inline notation'],
  ['ctrl+1 \u2026 ctrl+9', 'Set a bookmark'], ['1 \u2026 9', 'Go to the bookmark'], ['?', 'This help']
];
const STUDY_HELP: [string, string][] = [['d', 'Comment on the move'], ['g', 'Add a symbol to the move']];

export function view(ctrl: AnalyseCtrl): VNode {
  if ((window as any).ldReport) return modal({
    class: 'keyboard-help',
    onClose() { ctrl.keyboardHelp = false; ctrl.redraw(); },
    content: [h('h2', 'Keyboard shortcuts'), h('table.ldkeys', HELP.concat(ctrl.study ? STUDY_HELP : []).map(([k, t]) => h('tr', [h('td', h('kbd', k)), h('td', t)])))]
  });
  return modal({
    class: 'keyboard-help',
    onInsert(el: HTMLElement) {
      window.lidraughts.loadCssPath('analyse.keyboard')
      $(el).find('.scrollable').load('/analysis/help?study=' + (ctrl.study ? 1 : 0));
    },
    onClose() {
      ctrl.keyboardHelp = false;
      ctrl.redraw();
    },
    content: [
      h('div.scrollable', spinner())
    ]
  });
}
