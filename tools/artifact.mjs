// Turn the Vite build into a page for the Artifact host, which supplies its own document shell.
//   npx vite build && node tools/artifact.mjs
// Writes dist/artifact.html and prints the supporting files the page loads from dist/assets.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const html = readFileSync('dist/index.html', 'utf8');
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1].replace(/<meta charset[^>]*>\s*/, '').replace(/<meta name="viewport"[^>]*>\s*/, '');
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
writeFileSync('dist/artifact.html', `${head.trim()}\n${body.trim()}\n`);
const files = Object.fromEntries(readdirSync('dist/assets').map((f) => [`assets/${f}`, `dist/assets/${f}`]));
console.log(JSON.stringify(files, null, 2));
