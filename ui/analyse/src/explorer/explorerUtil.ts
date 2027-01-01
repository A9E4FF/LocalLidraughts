import { TablebaseMoveStats } from './interfaces';

export function colorOf(fen: Fen): Color {
  return (/^[WB]:/.test(fen) ? fen[0].toLowerCase() : fen.split(' ')[1]) === 'w' ? 'white' : 'black';
}

export function winnerOf(fen: Fen, move: TablebaseMoveStats): Color | undefined {
  const stm = /^[WB]:/.test(fen) ? fen[0].toLowerCase() : fen.split(' ')[1];
  if ((stm[0] == 'w' && move.wdl! < 0) || (stm[0] == 'b' && move.wdl! > 0))
    return 'white';
  if ((stm[0] == 'b' && move.wdl! < 0) || (stm[0] == 'w' && move.wdl! > 0))
    return 'black';
}
