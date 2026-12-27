// Builds the pages of the phone app into the folder given: node android/build_web.mjs <folder>
import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { options } from '../build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), files = path.join(here, '..', 'static'), out = path.resolve(process.argv[2]);
fs.rmSync(out, { recursive: true, force: true });
for (const f of ['index.html', 'style.css']) fs.cpSync(path.join(here, 'web', f), path.join(out, f));
for (const f of ['piece-css/wide_crown.css', 'piece/wide_crown', 'images/board/maple_100.jpg', 'images/board/maple_64.jpg', 'font/noto-sans-latin.woff2', 'font/noto-sans-bold-latin.woff2'])
  fs.cpSync(path.join(files, f), path.join(out, f), { recursive: true });
fs.cpSync(path.join(here, '..', 'LICENSE'), path.join(out, 'LICENSE.txt'));
await esbuild.build({ ...options, target: 'chrome70', minify: true, entryPoints: [path.join(here, 'web', 'viewer.ts')], outfile: path.join(out, 'viewer.js') });
