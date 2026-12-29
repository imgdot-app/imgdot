// Grafica dell'installazione: finestra del DMG (macos/dmg) e installatore Windows (windows/art).
// Stessa trama, stessi blu e stessa regola dell'app: la griglia è ferma e i pallini si spengono attorno a ciò che si legge.
//   node brand/build-installer.mjs   (su Mac, solo quando cambia il disegno: i file creati stanno nel repository)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const SHADES = [[24, 62, 178], [32, 104, 246], [70, 168, 255], [160, 208, 255]]; // come in web/dots.js
const n = (v) => +v.toFixed(2);
const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const tone = (p) => { p = clamp(p) * 3; const k = Math.min(2, Math.floor(p)); return `rgb(${SHADES[k].map((c, i) => Math.round(c + (SHADES[k + 1][i] - c) * (p - k)))})`; };
const dot = (x, y, r, fill, alpha = 1) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"${alpha < 1 ? ` opacity="${n(alpha)}"` : ''}/>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const wave = (x, y) => smooth(0.5 + 0.32 * Math.sin(x * 0.0125 + 1.1 + Math.sin(y * 0.011) * 1.4) + 0.3 * Math.sin(y * 0.021 - x * 0.006 + 0.4));

/** Trama ferma. quiet: riquadri [x, y, larghezza, altezza, sfumatura]; keep(x, y): quanto la trama è presente in quel punto. */
function field(w, h, { step = 13, dark = false, quiet = [], keep = () => 1, strength = 1 }) {
  let out = '';
  for (let j = 0; (j + 0.5) * step < h; j++) for (let i = 0; (i + 0.5) * step < w; i++) {
    const x = (i + 0.5) * step, y = (j + 0.5) * step, u = wave(x, y);
    let calm = 1;
    for (const [qx, qy, qw, qh, reach] of quiet) {
      const d = Math.hypot(Math.max(qx - x, 0, x - qx - qw), Math.max(qy - y, 0, y - qy - qh));
      calm = Math.min(calm, smooth((d + (hash(i, j) - 0.5) * reach * 0.3 * Math.min(1, d / 40) - 6) / reach));
    }
    calm *= clamp(keep(x, y));
    const alpha = (0.14 + 0.6 * u) * calm * strength;
    if (alpha > 0.012) out += dot(x, y, step * (0.05 + 0.115 * u) * (0.6 + 0.4 * calm), tone((dark ? 0.36 : 0.22) + 0.34 * u), alpha);
  }
  return out;
}
/** Sfera illuminata dall'alto a sinistra, sulla stessa griglia della trama. */
function globe(cx, cy, R, step, dark) {
  let out = '';
  for (let y = Math.ceil((cy - R) / step - 0.5); (y + 0.5) * step <= cy + R; y++) for (let x = Math.ceil((cx - R) / step - 0.5); (x + 0.5) * step <= cx + R; x++) {
    const px = (x + 0.5) * step, py = (y + 0.5) * step, d = Math.hypot(px - cx, py - cy) / R;
    if (d > 1) continue;
    const lit = smooth(1.08 - Math.hypot((px - cx) / R + 0.42, (py - cy) / R + 0.42) / 1.75);
    out += dot(px, py, step * (0.15 + 0.29 * lit), tone(dark ? 0.12 + 0.86 * lit : 0.1 + 0.62 * lit));
  }
  return out;
}
/** Freccia di pallini: crescono verso la punta, come nel pittogramma. */
function arrow(x0, y, step, count, color) {
  let out = '';
  for (let i = 0; i < count; i++) out += dot(x0 + i * step, y, step * (0.1 + 0.27 * (i / (count - 1))), color, 0.35 + 0.65 * (i / (count - 1)));
  const tip = x0 + (count - 1) * step;
  for (const k of [1, 2]) for (const s of [-1, 1]) out += dot(tip - k * step, y + s * k * step, step * (0.37 - k * 0.055), color, 1 - k * 0.12);
  return out;
}
const logo = (name, x, y, w) => { // il logo ufficiale, solo spostato e ridotto
  const s = fs.readFileSync(path.join(root, 'brand', name), 'utf8'), box = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/), k = w / box[1];
  return { h: box[2] * k, body: `<g transform="translate(${n(x)} ${n(y)}) scale(${k.toFixed(5)})">${s.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}</g>` };
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imgdot-arte-')), tool = path.join(tmp, 'svg2png');
execFileSync('swiftc', ['-O', path.join(root, 'brand/svg2png.swift'), '-o', tool]);
const png = (file, w, h, body, sizes) => {
  const from = path.join(tmp, 'x.svg');
  fs.writeFileSync(from, svg(w, h, body));
  for (const [suffix, k, dpi] of sizes) execFileSync(tool, [from, path.join(root, file + suffix + '.png'), String(Math.round(w * k)), String(Math.round(h * k)), String(dpi ?? 72)]);
};

/* ---------- Mac: finestra del DMG ---------- */
// Le icone stanno in (180, 214) e (480, 214), larghe 128: le posizioni sono in macos/dmg.swift.
{
  const W = 660, H = 440, mark = logo('logo-light.svg', W / 2 - 74, 42, 148);
  const quiet = [[W / 2 - 74, 42, 148, mark.h, 90], [116, 146, 128, 168, 95], [416, 146, 128, 168, 95], [250, 42, 160, 196, 80]];
  const body = `<rect width="${W}" height="${H}" fill="#fcfbf9"/>${field(W, H, { quiet })}${mark.body}${arrow(276, 214, 13.5, 9, '#1f63ea')}`;
  png('macos/dmg/background', W, H, body, [['', 1], ['@2x', 2, 144]]);
  execFileSync('tiffutil', ['-cathidpicheck', path.join(root, 'macos/dmg/background.png'), path.join(root, 'macos/dmg/background@2x.png'), '-out', path.join(root, 'macos/dmg/background.tiff')], { stdio: 'ignore' });
  for (const f of ['background.png', 'background@2x.png']) fs.rmSync(path.join(root, 'macos/dmg', f));
}

/* ---------- Windows: installatore, chiaro e scuro ---------- */
// La pagina è 596×432; il pannello a sinistra di benvenuto e fine è 202×386, in alto. Trama e pannello usano la stessa griglia, quindi combaciano.
for (const dark of [false, true]) {
  const W = 596, H = 432, PW = 202, PH = 386, step = 11, name = dark ? 'dark' : 'light', bg = dark ? '#0d0d0f' : '#fcfbf9';
  const mark = logo(`logo-${name}.svg`, PW / 2 - 62, 262, 124), sign = [PW / 2 - 62, 262, 124, mark.h, 58], ball = [step * 9 - 53, step * 15 - 53, 106, 106, 46];
  // Angolo in basso a sinistra: c'è in tutte le pagine e svanisce piano verso l'alto e verso i pulsanti. Il pannello gli lascia il posto.
  const corner = (x, y) => smooth((y - 318) / 110) * smooth((262 - x) / 190), side = (x) => smooth((PW - 4 - x) / 70);
  const panel = field(PW, PH, { step, dark, quiet: [sign, ball], keep: (x, y) => side(x) * (1 - corner(x, y)), strength: 0.95 }) + globe(step * 9, step * 15, 53, step, dark) + mark.body;
  png(`windows/art/panel-${name}`, PW, PH, panel, [['', 3]]);
  png(`windows/art/back-${name}`, W, H, `<rect width="${W}" height="${H}" fill="${bg}"/>${field(W, H, { step, dark, quiet: [sign], keep: corner })}`, [['', 2]]);
  // Avanzamento: 32 pallini che si accendono uno dopo l'altro.
  const BW = 512, BH = 20, row = (draw) => `<rect width="${BW}" height="${BH}" fill="${bg}"/>${Array.from({ length: 32 }, (_, i) => draw(16 * i + 8, i / 31)).join('')}`;
  png(`windows/art/progress-off-${name}`, BW, BH, row((x) => dot(x, BH / 2, 2, dark ? '#3a3a42' : '#d3d6de')), [['', 2]]);
  png(`windows/art/progress-on-${name}`, BW, BH, row((x, p) => dot(x, BH / 2, 4.6, tone(0.24 + 0.4 * p))), [['', 2]]);
  for (const k of ['off', 'on']) { // Inno Setup carica da codice solo immagini BMP
    const f = path.join(root, `windows/art/progress-${k}-${name}`);
    execFileSync('sips', ['-s', 'format', 'bmp', `${f}.png`, '--out', `${f}.bmp`], { stdio: 'ignore' });
    fs.rmSync(`${f}.png`);
  }
}
const pictogram = fs.readFileSync(path.join(root, 'brand/logo-dark.svg'), 'utf8').match(/<g fill="#3d8dff">([\s\S]*?)<\/g>/)[0];
png('windows/art/mark', 58, 58, `<g transform="translate(5 5) scale(${48 / 201.6})">${pictogram}</g>`, [['', 4]]);
fs.rmSync(tmp, { recursive: true });
