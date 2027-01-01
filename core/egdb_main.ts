// Reads the endgame databases in the main process of the program. They are in the folder "endgames" beside the program
// (or next to the program's folder): frisian8/*.feg, frisian10/*.feg (10x10 up to 4 pieces) and
// frisian/2 to 5 (Scan's data/bb_frisian).
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { Files, ourFiles, scanFiles, table, Database, Table } from './egdb';

function filesIn(dirs: string[]): Files {
  const handles = new Map<string, number | null>();
  const open = (name: string): number | null => {
    let fd = handles.get(name);
    if (fd === undefined) {
      fd = null;
      for (const d of dirs) { try { fd = fs.openSync(path.join(d, name), 'r'); break; } catch (e) { /* not there */ } }
      if (fd !== null) handles.set(name, fd); // a file that is missing is looked for again, it may be added
    }
    return fd;
  };
  return {
    size: name => { const fd = open(name); return fd === null ? null : fs.fstatSync(fd).size; },
    read(name, from, length) {
      const b = Buffer.alloc(length), got = fs.readSync(open(name)!, b, 0, length, from);
      if (got !== length) throw new Error('The endgame file ' + name + ' is too short.');
      return b;
    },
    inflate: packed => zlib.inflateRawSync(packed),
  };
}

export function database(variant: string, dirs: string[]): Database {
  const files = filesIn(dirs);
  if (variant === 'frisian8') return { lookup: ourFiles(files, 'frisian8') };
  // 10x10: our own files hold the distance for the smallest endings; Scan's bitbases, without distances, the rest
  const own = ourFiles(files, 'frisian10'), scan = scanFiles(files, 'frisian');
  return { lookup: (t, squares) => own(t, squares) || scan(t) };
}
const open: Record<string, Database> = {};
export function probe(dirs: string[], variant: string, fen: string, quiet: number): Table {
  if (variant !== 'frisian8' && variant !== 'frisian') throw new Error('no database for ' + variant);
  const key = variant + '|' + dirs.join('|');
  return table(open[key] = open[key] || database(variant, dirs), variant, fen, quiet);
}
