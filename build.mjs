// Builds the app into dist/app (the folder that belongs in LidraughtsDesktop/resources/app).
// Usage: npm install && npm run build
import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));
const ui = path.join(root, 'ui'), out = path.join(root, 'dist', 'app');
const main = { common: 'common.ts', draughts: 'main.ts', tree: 'main.ts', game: 'game.ts', chat: 'main.ts', nvui: 'main.ts', ceval: 'main.ts', draughtsground: 'draughtsground.ts' };
export const plugin = {
  name: 'ui-alias',
  setup(b) {
    b.onResolve({ filter: /^snabbdom(\/.*)?$/ }, args => {
      const sub = args.path.slice('snabbdom'.length + 1);
      const c = [sub + '.js', sub, path.join(sub, 'index.js'), 'snabbdom.js'].map(x => path.join(ui, 'snabbdom', x)).find(x => fs.existsSync(x) && fs.statSync(x).isFile());
      return { path: c };
    });
    b.onResolve({ filter: /^(common|draughts|tree|game|chat|nvui|ceval|draughtsground)(\/.*)?$/ }, args => {
      const [, pkg, sub] = args.path.match(/^([a-z]+)(?:\/(.*))?$/);
      const base = path.join(ui, pkg, 'src');
      const cands = sub ? [path.join(base, sub + '.ts'), path.join(base, sub, 'index.ts'), path.join(base, sub + '.js')] : [path.join(base, main[pkg])];
      const c = cands.find(x => fs.existsSync(x));
      return c ? { path: c } : { errors: [{ text: 'cannot resolve ' + args.path }] };
    });
  },
};
export const options = { bundle: true, plugins: [plugin], target: 'chrome120', logLevel: 'error', loader: { '.wasm': 'binary' }, define: { 'process.env.NODE_ENV': '"production"' } };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // --frisian: Lidraughts Frisian, the same program with the Frisian boards only and a start page (core/edition.ts)
  const frisian = process.argv.includes('--frisian'), out = path.join(root, 'dist', frisian ? 'frisian' : 'app');
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'app'), out, { recursive: true });
  fs.cpSync(path.join(root, 'static'), path.join(out, 'ui2'), { recursive: true });
  await esbuild.build({ ...options, entryPoints: [path.join(root, 'src/desktop.ts')], outfile: path.join(out, 'ui2/js/desktop.js') });
  await esbuild.build({ ...options, entryPoints: [path.join(root, 'src/look_start.ts')], outfile: path.join(out, 'ui2/js/look.js') });
  if (frisian) {
    fs.writeFileSync(path.join(out, 'ui2/js/edition.js'), "window.ldEdition = 'frisian';\n");
    fs.writeFileSync(path.join(out, 'edition.json'), '{ "edition": "frisian" }\n');
    // the name also names the folder of the settings, so that the two programs do not share their boards and studies
    const pack = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
    fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({ ...pack, name: 'lidraughts-frisian', productName: 'Lidraughts Frisian' }, null, 2) + '\n');
    const html = path.join(out, 'ui2/index.html');
    fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace('<title>Lidraughts Desktop</title>', '<title>Lidraughts Frisian</title>').replace('<html class="light">', '<html class="light frisian-edition">'));
  }
  await esbuild.build({ ...options, entryPoints: [path.join(root, 'core/egdb_main.ts')], outfile: path.join(out, 'egdb.js'), platform: 'node', format: 'cjs', target: 'node20' });
  console.log('built', out);
}
