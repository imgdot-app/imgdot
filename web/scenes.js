// Scene della home, disegnate in scala di grigi: la trama le traduce in pallini blu.
// Ogni funzione riceve contesto, larghezza, altezza e secondi dall'inizio della scena.
const TAU = Math.PI * 2;
const gray = (v) => `rgb(${v},${v},${v})`;
const ease = (v) => { v = Math.min(1, Math.max(0, v)); return 1 - (1 - v) ** 3; };
const disc = (x, cx, cy, r, v) => { x.fillStyle = gray(v); x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); };
function hills(x, w, h, base, amp, freq, shift, v) {
  x.fillStyle = gray(v);
  x.beginPath(); x.moveTo(0, h);
  for (let i = 0; i <= 60; i++) { const u = i / 60; x.lineTo(u * w, h * (base - amp * (Math.sin(u * freq + shift) * 0.6 + Math.sin(u * freq * 2.3 + shift * 1.7) * 0.4))); }
  x.lineTo(w, h); x.fill();
}

function sunrise(x, w, h, t) {
  const y = h * (0.72 - 0.38 * ease(t / 4.5));
  const g = x.createRadialGradient(w / 2, y, 0, w / 2, y, h * 0.75);
  g.addColorStop(0, gray(120)); g.addColorStop(1, gray(0));
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  disc(x, w / 2, y, h * 0.19, 255);
  hills(x, w, h, 0.62, 0.2, 7, 0.6 + t * 0.05, 175);
  hills(x, w, h, 0.76, 0.1, 5, 2.4 + t * 0.09, 115);
  hills(x, w, h, 0.9, 0.07, 7, 4 + t * 0.14, 62);
}

function lighthouse(x, w, h, t) {
  const cx = w * 0.5, top = h * 0.24, a = Math.sin(t * 0.75) * 0.34;
  for (const side of [-1, 1]) {
    const g = x.createRadialGradient(cx, top, 0, cx, top, w * 0.52);
    g.addColorStop(0, gray(215)); g.addColorStop(1, gray(0));
    x.fillStyle = g;
    x.beginPath(); x.moveTo(cx, top);
    for (const d of [-0.2, 0.2]) x.lineTo(cx + side * Math.cos(a + d) * w, top + Math.sin(a + d) * w * side);
    x.fill();
  }
  const s = h * 0.075;
  x.fillStyle = gray(165);
  x.beginPath(); x.moveTo(cx - s * 0.85, top + s); x.lineTo(cx + s * 0.85, top + s); x.lineTo(cx + s * 1.5, h * 0.86); x.lineTo(cx - s * 1.5, h * 0.86); x.fill();
  x.fillStyle = gray(60);
  for (const k of [0.42, 0.62]) x.fillRect(cx - s * 1.3, h * k, s * 2.6, h * 0.07);
  disc(x, cx, top, s * 1.15, 255);
  for (let i = 0; i < 3; i++) hills(x, w, h, 0.8 + i * 0.07, 0.03, 15 - i * 3, t * (1.1 + i * 0.35) * (i % 2 ? -1 : 1), 170 - i * 45);
}

function bloom(x, w, h, t) {
  const open = 0.35 + 0.65 * ease(t / 4), R = h * 0.4;
  for (const [n, k, v, spin] of [[7, 1.12, 105, 0.12], [7, 0.62, 215, 0.12]]) {
    for (let i = 0; i < n; i++) {
      x.save();
      x.translate(w / 2, h / 2); x.rotate((i / n) * TAU + t * spin);
      x.fillStyle = gray(v); x.globalAlpha = 0.86;
      x.beginPath(); x.ellipse(R * k * open * 0.6, 0, R * k * open * 0.45, R * k * 0.2, 0, 0, TAU); x.fill();
      x.restore();
    }
  }
  disc(x, w / 2, h / 2, R * 0.13, 255);
}

function planet(x, w, h, t) {
  const cx = w / 2, cy = h / 2, r = h * 0.27;
  for (let i = 0; i < 16; i++) {
    const px = ((Math.sin(i * 91.7) * 0.5 + 0.5) * w + t * 3) % w, py = (Math.sin(i * 47.3) * 0.5 + 0.5) * h;
    disc(x, px, py, h * 0.012, 90 + 90 * Math.sin(t * 2 + i));
  }
  const ring = (from, to) => {
    x.save(); x.translate(cx, cy); x.rotate(-0.32 + Math.sin(t * 0.4) * 0.06);
    x.lineWidth = h * 0.05; x.strokeStyle = gray(205);
    x.beginPath(); x.ellipse(0, 0, r * 1.95, r * 0.5, 0, from, to); x.stroke(); x.restore();
  };
  ring(Math.PI, TAU);
  const a = t * 0.35 - 2.4;
  const g = x.createRadialGradient(cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.5, 0, cx, cy, r * 1.25);
  g.addColorStop(0, gray(255)); g.addColorStop(0.55, gray(140)); g.addColorStop(1, gray(25));
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill();
  ring(0, Math.PI);
}

export const SCENES = [sunrise, lighthouse, bloom, planet];

/** Parola composta dai pallini, percorsa da una luce che scorre piano. */
export const greeting = (word) => (x, w, h, t) => {
  const size = Math.min(h * 0.72, w * 0.74 / (word.length * 0.6));
  x.font = `700 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  const at = (t * 0.24) % 1.7 - 0.35, g = x.createLinearGradient(0, 0, w, h * 0.5);
  for (const [d, v] of [[-0.3, 150], [0, 255], [0.3, 150]]) g.addColorStop(Math.min(1, Math.max(0, at + d)), gray(v));
  x.fillStyle = g;
  x.fillText(word, w / 2, h / 2 + size * 0.35);
};

/** Sfera che si riempie dal basso: `level()` dice quanto, da 0 a 1. È la stessa sfera da cui nasce il simbolo. */
export const globe = (level) => (x, w, h, t) => {
  const R = h * 0.4, cx = w / 2, cy = h / 2, img = x.createImageData(w, h), p = level();
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) {
    const dx = (i + 0.5 - cx) / R, dy = (j + 0.5 - cy) / R, d = dx * dx + dy * dy;
    let v = 0;
    if (d < 1) {
      const dz = Math.sqrt(1 - d), lon = Math.atan2(dx, dz) + t * 0.32;
      const light = Math.max(0, 0.52 - dx * 0.4 - dy * 0.46 + dz * 0.3);
      const bands = 0.5 + 0.5 * Math.sin(lon * 3 + Math.sin(dy * 5 + t * 0.4) * 1.1) * Math.cos(dy * 3.2);
      const line = 1.12 - 2.24 * p + Math.sin(dx * 4 + t * 1.5) * 0.045 + Math.sin(dx * 7 - t * 1.1) * 0.025;
      const full = Math.min(1, Math.max(0, (dy - line) / 0.12 + 0.5)), shore = p > 0.01 && p < 0.99 ? Math.exp(-(((dy - line) / 0.09) ** 2)) : 0;
      v = 26 + light * 34 + full * (18 + light * (110 + bands * 100)) + shore * 90;
      v *= Math.min(1, (1 - d) * 9 + 0.25);
    }
    img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.min(255, v); img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
};
