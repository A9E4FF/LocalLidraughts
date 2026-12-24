import { isPlayerTurn } from 'game';
import { aborted, finished } from 'game/status';
import RoundController from './ctrl';

const initialTitle = document.title;

export function init() {} // desktop: no tab icon to blink

export function set(ctrl: RoundController, text?: string) {
  if (ctrl.data.player.spectator) return;
  if (!text) {
    if (aborted(ctrl.data) || finished(ctrl.data)) {
      text = ctrl.trans('gameOver');
    } else if (isPlayerTurn(ctrl.data)) {
      text = ctrl.trans('yourTurn');
    } else {
      text = ctrl.trans('waitingForOpponent');
    }
  }
  document.title = text + " - " + initialTitle;
}
