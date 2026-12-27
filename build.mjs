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
  fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
  fs.cpSync(path.join(root, 'app'), out, { recursive: true });
  fs.cpSync(path.join(root, 'static'), path.join(out, 'ui2'), { recursive: true });
  await esbuild.build({ ...options, entryPoints: [path.join(root, 'src/desktop.ts')], outfile: path.join(out, 'ui2/js/desktop.js') });
  await esbuild.build({ ...options, entryPoints: [path.join(root, 'src/look_start.ts')], outfile: path.join(out, 'ui2/js/look.js') });
  console.log('built', out);
}
