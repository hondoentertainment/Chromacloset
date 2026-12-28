// Fails when the production build would open as a blank page (the app is not in
// the bundle), depends on outside scripts, or contains the Gemini key.
import { readFileSync, readdirSync } from 'node:fs';

const html = readFileSync('dist/index.html', 'utf8');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);
const code = readdirSync('dist/assets')
  .filter(f => f.endsWith('.js'))
  .map(f => readFileSync(`dist/assets/${f}`, 'utf8'))
  .join('\n');
const key = process.env.GEMINI_API_KEY;

const problems = [
  !scripts.some(s => s.startsWith('/assets/')) && 'dist/index.html does not load the app',
  scripts.some(s => /^(https?:)?\/\//.test(s)) && 'dist/index.html loads a script from another site',
  !code.includes('Outfits from clothes you already own') && 'the start page is missing from the bundle',
  key && code.includes(key) && 'the Gemini key is in the public bundle',
].filter(Boolean);

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Build looks complete.');
