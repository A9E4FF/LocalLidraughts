// Which program this is. The same source builds Lidraughts Desktop (every variant) and Lidraughts Frisian (the Frisian boards only,
// with a start page). The page of the second one sets window.ldEdition before anything else runs (static/js/edition.js, see build.mjs).
import type { VariantKey } from './rules';

export const FRISIAN_ONLY: boolean = (globalThis as any).ldEdition === 'frisian';
/** The board used when nothing says which one. */
export const BASE_VARIANT: VariantKey = FRISIAN_ONLY ? 'frisian' : 'standard';
/** Whether this program plays the variant. */
export const offered = (v: string): boolean => !FRISIAN_ONLY || v.indexOf('frisian') === 0;
export const OTHER_GAME = 'Lidraughts Frisian only plays Frisian draughts, and this is a game of another kind.';
