// Random book positions to start a game from. The positions and their evaluations are in static/js/book_<variant>.js,
// made by book_build/ and loaded when they are needed first.
import { Color, VariantKey } from '../core/rules';

export type Balance = 'any' | 'me' | 'equal' | 'engine';
export const BALANCES: [Balance, string][] = [['any', 'Any position'], ['me', 'Favourable for me'], ['equal', 'Equal'], ['engine', 'Favourable for the engine']];
export const FAVOURABLE = 40, EQUAL = 20; // hundredths of a man: at least, at most. What lies between is only in "any"
export const LARGEST = 70; // positions where one side is further ahead than this are never drawn
export const hasBook = (v: VariantKey) => v === 'frisian';

declare const window: any;
type Entry = [fen: string, white: number]; // evaluation from White's side, hundredths of a man
const books: Record<string, Promise<Entry[]>> = {};

export function loadBook(v: VariantKey): Promise<Entry[]> {
  return books[v] = books[v] || new Promise((resolve, reject) => {
    const e = document.createElement('script'); e.src = 'js/book_' + v + '.js';
    e.onload = () => resolve(String(window.ldBook[v]).split('\n').map(l => { const [fen, s] = l.split(' '); return [fen, +s] as Entry; }).filter(e => Math.abs(e[1]) <= LARGEST));
    e.onerror = () => { delete books[v]; reject(new Error('The book positions could not be read.')); };
    document.head.appendChild(e);
  });
}
export function suits(white: number, me: Color, b: Balance): boolean {
  const mine = me === 'w' ? white : -white;
  return b === 'any' || (b === 'equal' ? Math.abs(mine) <= EQUAL : b === 'me' ? mine >= FAVOURABLE : mine <= -FAVOURABLE);
}
/** A random position of the book, as a FEN. */
export async function drawPosition(v: VariantKey, me: Color, b: Balance, random: () => number = Math.random): Promise<string> {
  const fit = (await loadBook(v)).filter(e => suits(e[1], me, b));
  return fit[Math.floor(random() * fit.length)][0];
}
