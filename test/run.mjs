// Runs the tests that need no window. The tests in the real app are in test/e2e.cjs.
import esbuild from 'esbuild'; import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process'; import { options } from '../build.mjs';
const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
let bad = 0;
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.ts'))) {
  const out = path.join(dir, '..', 'dist', 'test', f.replace('.ts', '.cjs'));
  await esbuild.build({ ...options, platform: 'node', entryPoints: [path.join(dir, f)], outfile: out });
  try { execFileSync(process.execPath, [out], { stdio: 'inherit' }); } catch { bad++; console.error('FAILED', f); }
}
process.exit(bad ? 1 : 0);
