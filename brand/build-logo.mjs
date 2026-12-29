// Logo di imgDOT: sfera di pallini + nome. Solo tracciati vettoriali e tinte piatte.
// «img» in Bold e «DOT» in Regular (MADE Outer Sans), estratte in tracciati da extract-letters.py in letters.json.
import fs from 'node:fs';
import path from 'node:path';

const dir = import.meta.dirname;
const n = (v) => +v.toFixed(3);
const smooth = (v) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };

/* ---------- Costruzione ---------- */
/** Sfera: griglia 5×5 senza angoli, luce dall'alto a sinistra. */
export const sphere = (S) => {
  const N = 5, p = S / (N - 1 + 0.88), out = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if ((x === 0 || x === N - 1) && (y === 0 || y === N - 1)) continue;
    const u = x / 2 - 1, v = y / 2 - 1;
    const lit = smooth(1 - Math.hypot(u + 0.5, v + 0.5) / 2.05);
    out.push([n(p * (0.44 + x)), n(p * (0.44 + y)), n(p * (0.13 + 0.31 * lit))]);
  }
  return out;
};
// Il nome sta sulla griglia della sfera: maiuscole alte due passi esatti, dalla seconda alla quarta fila di pallini.
// H, l'altezza della sfera (≈ 201,6), resta quella del pittogramma originale. Il puntino della «i» è un pallino della stessa griglia: seconda fila, due colonne dopo la sfera; largo quanto l'asta.
const H = 127 + 46271.4 / 620.286, STEP = H / 4.88, at = (i) => STEP * (0.44 + i);
const letters = JSON.parse(fs.readFileSync(path.join(dir, 'letters.json'), 'utf8'));
const GAPS = [12, 10, 15, 9, 4.5]; // spazi corretti a occhio: diritto-diritto, diritto-tondo, stacco fra le due parole, tondo-diritto, sotto la T
const k = STEP * 2 / 100, stem = letters[0].w * k;
const tittle = [n(at(6)), n(at(1)), n(stem / 2)];
let x = at(6) - stem / 2;
const words = letters.map(({ d, w }, i) => {
  const m = [n(k), 0, 0, n(k), n(x), n(at(1))];
  x += w * k + (GAPS[i] ?? 0);
  return { d, m };
});
const dots = sphere(H);
const VIEW = [0, 0, n(x), n(H)];

/* ---------- Uscite ---------- */
const THEMES = { dark: ['#3d8dff', '#f3f2ef'], light: ['#1f63ea', '#1b1a1c'], black: ['#000', '#000'], white: ['#fff', '#fff'] };
const circles = (list) => list.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
export const logo = ([mark, text], attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW.join(' ')}" overflow="visible" role="img" aria-label="imgDOT"${attrs}>`
  + `<g ${mark}>${circles(dots)}</g><g ${text}>${words.map(({ d, m }) => `<path transform="matrix(${m.join(' ')})" d="${d}"/>`).join('')}<circle cx="${tittle[0]}" cy="${tittle[1]}" r="${tittle[2]}"/></g></svg>`;
const fill = (c) => c.map((v) => `fill="${v}"`);

if (process.argv[2] === '--sheet') {
  const put = (t, x, y, w) => logo(fill(THEMES[t]), ` x="${x}" y="${y}" width="${w}" height="${w * VIEW[3] / VIEW[2]}"`);
  const side = (t, x, bg) => `<rect x="${x}" width="800" height="1600" fill="${bg}"/>${put(t, x + 100, 160, 600)}${put(t, x + 100, 480, 300)}${put(t, x + 500, 500, 150)}${put(t, x + 500, 580, 110)}`
    + `<rect x="${x}" y="800" width="800" height="800" fill="${t === 'dark' ? '#3d8dff' : '#e9eef8'}"/>${put(t === 'dark' ? 'white' : 'black', x + 200, 1100, 400)}`;
  fs.writeFileSync(process.argv[3], `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1600" width="1600" height="1600">${side('dark', 0, '#000')}${side('light', 800, '#fff')}</svg>`);
} else {
  for (const [t, c] of Object.entries(THEMES)) fs.writeFileSync(path.join(dir, `logo-${t}.svg`), logo(fill(c)) + '\n');
  // In pagina i colori arrivano dal tema; la splash screen usa gli stessi tracciati.
  const page = path.join(dir, '..', 'web', 'index.html'), html = fs.readFileSync(page, 'utf8');
  if (!html.includes('<!--logo-->')) throw new Error('Segnaposto del logo assente in web/index.html');
  fs.writeFileSync(page, html.replace(/<!--logo-->[\s\S]*?<!--\/logo-->/, `<!--logo-->${logo(['class="mark"', 'class="words"'], ' class="logo"')}<!--/logo-->`));
  const icon = 236; // simbolo da solo, su fondo scuro: icona dell'app
  fs.writeFileSync(path.join(dir, '..', 'web', 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" rx="92" fill="#0b0d14"/><g transform="translate(${(400 - icon) / 2 + 6} ${(400 - icon) / 2 + 6})" fill="${THEMES.dark[0]}">${circles(sphere(icon))}</g></svg>\n`);
  fs.writeFileSync(path.join(dir, '..', 'web', 'logo.js'), `// Generato da brand/build-logo.mjs: non modificare a mano.\nexport const LOGO = ${JSON.stringify({ w: VIEW[2], h: VIEW[3], dots, tittle, words })};\n`);
}
