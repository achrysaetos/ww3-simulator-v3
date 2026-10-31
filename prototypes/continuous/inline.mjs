// Fold the Vite build into one self-contained page for the Artifact host.
//   npx vite build --config prototypes/continuous/vite.config.ts && node prototypes/continuous/inline.mjs
// Writes dist/artifact.html (head and body contents, as tools/artifact.mjs does) and dist/play.html (a whole document).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(import.meta.dirname, 'dist');
let html = readFileSync(join(dist, 'index.html'), 'utf8');
for (const f of readdirSync(join(dist, 'assets'))) {
  if (!f.endsWith('.js')) continue;
  const js = readFileSync(join(dist, 'assets', f), 'utf8').replace(/<\/script/g, '<\\/script');
  html = html.replace(new RegExp(`<script type="module" crossorigin src="./assets/${f.replace('.', '\\.')}"></script>`), () => '');
  html = html.replace('</body>', () => `<script type="module">${js}</script>\n</body>`);
}
writeFileSync(join(dist, 'play.html'), html);
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1].replace(/<meta charset[^>]*>\s*/, '').replace(/<meta name="viewport"[^>]*>\s*/, '');
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
writeFileSync(join(dist, 'artifact.html'), `${head.trim()}\n${body.trim()}\n`);
console.log(`dist/play.html ${(html.length / 1024).toFixed(0)} KB, dist/artifact.html`);
