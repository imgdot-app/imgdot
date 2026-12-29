// Trama di pallini: è l'elemento visivo dell'app.
// attesa → i pallini ondeggiano; anteprima → ne seguono luci e ombre, sempre in blu;
// reveal → si mescolano all'immagine finale e si sciolgono.
// liveGen → appena c'è un'anteprima si allontanano dal centro e lasciano vedere il lavoro del modello.

// Solo blu e azzurri. PALETTE scorre in cerchio, SHADES va dalle ombre alle luci.
const PALETTE = [[30, 84, 224], [38, 126, 255], [72, 172, 255], [140, 200, 255], [72, 172, 255], [38, 126, 255]];
export const SHADES = [[24, 62, 178], [32, 104, 246], [70, 168, 255], [160, 208, 255]];
export const light = matchMedia('(prefers-color-scheme: light)');
export const still = matchMedia('(prefers-reduced-motion: reduce)');
export const clamp = (v) => Math.min(1, Math.max(0, v));
export const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
export const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Rumore morbido: dà all'onda di rivelazione un bordo irregolare, organico. */
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(x - xi), v = smooth(y - yi);
  const top = hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u;
  const bottom = hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u;
  return top * (1 - v) + bottom * v;
}

export function paletteAt(v, out, o) {
  const p = (((v % 1) + 1) % 1) * PALETTE.length;
  const a = PALETTE[Math.floor(p) % PALETTE.length], b = PALETTE[(Math.floor(p) + 1) % PALETTE.length];
  const f = p - Math.floor(p);
  for (let c = 0; c < 3; c++) out[o + c] = a[c] + (b[c] - a[c]) * f;
}

export class DotField {
  /**
   * ambient: versione tenue a tutto schermo che reagisce al cursore.
   * scenes: scene che la trama ambientale compone; measure() dice dove (stage) attorno a cosa attenuarsi (quiet, con l'ampiezza della sfumatura in reach)
   *   e l'area visibile ai cui bordi attenuarsi (area).
   * bleed: quanto la trama deborda oltre l'immagine; radius: angoli dell'immagine finale.
   */
  constructor(canvas, { gap = 13, ambient = false, bleed = 0, radius = 0, scenes = null, measure = null } = {}) {
    Object.assign(this, { canvas, gap, ambient, bleed, radius, scenes, measure, progress: 0, shown: 0, pointer: null, glow: 0, revealAt: 0, liveGen: false, open: 0, frame: null });
    this.phase = Math.random() * 300; // ogni trama ha un movimento proprio
    this.ctx = canvas.getContext('2d');
    this.start = performance.now();
    this.resizer = new ResizeObserver(() => {
      // Cambiare misura svuota la tela: si ridisegna subito, altrimenti lampeggia mentre si ridimensiona.
      if (this.layout() && !this.dead && !this.paused && !this.held) this.draw(still.matches ? 0 : (performance.now() - this.start) / 1000, 0, performance.now());
    });
    this.resizer.observe(canvas);
    this.layout();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  layout() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h || (w === this.w && h === this.h)) return false;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = w; this.h = h;
    this.rimSize = this.bleed + Math.min(w, h) * 0.13; // larghezza della dissolvenza ai bordi
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // La trama ambientale continua oltre i bordi: trascinandola verso l'interno entrano pallini nuovi, mai un vuoto.
    this.over = this.ambient ? Math.ceil(110 / this.gap) : 0;
    this.cols = Math.max(4, Math.round(w / this.gap)) + this.over * 2;
    this.rows = Math.max(4, Math.round(h / this.gap)) + this.over * 2;
    const n = this.cols * this.rows;
    this.color = new Float32Array(n * 3);
    this.lum = new Float32Array(n).fill(0.5);
    this.body = new Float32Array(n * 4); // spostamento x,y e velocità x,y di ogni pallino
    this.target = null;
    this.layer = null;
    for (let i = 0; i < n; i++) paletteAt(((i % this.cols) / this.cols + Math.floor(i / this.cols) / this.rows) * 0.5, this.color, i * 3);
    if (this.source) this.sample(this.source);
    if (this.final && !this.plain) this.prepareReveal();
    return true;
  }

  /** Riduce l'immagine a una tonalità di blu per pallino, in base alla luminosità. */
  sample(img) {
    this.source = img;
    if (!this.cols) return;
    const c = document.createElement('canvas');
    c.width = this.cols; c.height = this.rows;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    // Oltre il bordo dell'immagine la trama prosegue con le stesse tonalità.
    x.drawImage(img, 0, 0, c.width, c.height);
    const bx = this.bleed / this.w * c.width, by = this.bleed / this.h * c.height;
    x.drawImage(img, bx, by, c.width - bx * 2, c.height - by * 2);
    const px = x.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < px.length; i += 4) {
      const p = ((px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) / 255) * (SHADES.length - 1);
      const k = Math.min(SHADES.length - 2, Math.floor(p));
      px[i + 3] = (p / (SHADES.length - 1)) * 255; // la luminosità regola anche la grandezza
      for (let j = 0; j < 3; j++) px[i + j] = SHADES[k][j] + (SHADES[k + 1][j] - SHADES[k][j]) * (p - k);
    }
    this.target = px;
  }

  async preview(src) {
    const img = new Image();
    img.src = src;
    try { await img.decode(); } catch { return; }
    if (this.final) return;
    this.sample(img);
    this.show(img);
  }

  /** Fotogramma visibile in LiveGen: quello nuovo affiora sopra il precedente. */
  show(img) {
    this.before = this.open > 0 ? this.frame : null;
    // L'anteprima leggera è piccola e granulosa: dimezzarla ne media la grana, poi l'ingrandimento la distende.
    if (img.naturalWidth && Math.max(img.naturalWidth, img.naturalHeight) < 256) {
      const c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = Math.ceil(img.naturalWidth / 2); c.height = Math.ceil(img.naturalHeight / 2);
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, 0, 0, c.width, c.height);
      img = c;
    }
    this.frame = img;
    this.mixAt = performance.now();
  }

  reveal(img, done) {
    this.final = img;
    this.done = done;
    this.sample(img);
    this.revealAt = performance.now();
    // Con i pallini già lontani l'immagine finale è solo l'ultimo passo.
    if (this.liveGen) { this.plain = true; this.show(img); return; }
    this.duration = still.matches ? 1 : 2600;
    if (this.cols) this.prepareReveal();
  }

  /** Disegna l'immagine attraverso una maschera a bassa risoluzione: l'ingrandimento la rende morbida. */
  blend(img, mask) {
    const { w, h, layer, small, ctx, bleed: b } = this;
    small.putImageData(mask, 0, 0);
    layer.globalCompositeOperation = 'copy';
    layer.drawImage(small.canvas, 0, 0, w, h);
    layer.globalCompositeOperation = 'source-in';
    layer.drawImage(img, b, b, w - b * 2, h - b * 2);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(b, b, w - b * 2, h - b * 2, this.radius);
    ctx.clip();
    // Tutto aperto: l'immagine si disegna diretta, con i bordi nitidi.
    if (mask === this.openMask && this.open === 1) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, b, b, w - b * 2, h - b * 2); } else ctx.drawImage(layer.canvas, 0, 0, w, h);
    ctx.restore();
  }

  /** Superfici d'appoggio per fondere trama e immagine, ricreate se il riquadro cambia misura. */
  prepareLayers() {
    const make = (cw, ch) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; return x; };
    this.layer = make(this.canvas.width, this.canvas.height);
    this.layer.setTransform(this.canvas.width / this.w, 0, 0, this.canvas.height / this.h, 0, 0);
    this.small = make(this.cols, this.rows);
    this.openMask = this.small.createImageData(this.cols, this.rows);
    return make;
  }

  prepareReveal() {
    const make = this.prepareLayers();
    this.blurMask = this.small.createImageData(this.cols, this.rows);
    this.sharpMask = this.small.createImageData(this.cols, this.rows);
    const soft = make(Math.max(8, this.cols >> 1), Math.max(8, this.rows >> 1));
    soft.drawImage(this.final, 0, 0, soft.canvas.width, soft.canvas.height);
    this.soft = soft.canvas;
  }

  /**
   * Motion graphics: compone le scene una dopo l'altra, passando ogni volta dalla trama libera.
   * Restituisce quanto è formata la scena (0 trama libera, 1 scena completa).
   */
  playScene(t, w, h) {
    const { seconds: length = 8.5, hold } = this.scenes;
    const i = Math.floor(t / length) % this.scenes.length, s = hold ? t : t % length;
    this.stage ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const c = this.stage.canvas, cw = Math.max(8, Math.round((w / this.gap) * 2)), ch = Math.max(8, Math.round((h / this.gap) * 2));
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    this.stage.fillStyle = '#000';
    this.stage.fillRect(0, 0, cw, ch);
    this.scenes[i](this.stage, cw, ch, still.matches ? 4 : s);
    this.pixels = this.stage.getImageData(0, 0, cw, ch).data;
    return still.matches ? 1 : smooth(s / (length * 0.3)) * (hold ? 1 : 1 - smooth((s - length * 0.75) / (length * 0.235)));
  }

  /**
   * Cambia ciò che la trama compone: quella in corso si scioglie, poi si forma la nuova.
   * `hold`: resta formata; `seconds`: durata di ogni scena.
   */
  compose(scenes, { hold = false, seconds = 8.5 } = {}) {
    this.next = Object.assign([...scenes], { hold, seconds });
    this.leaveAt = performance.now();
  }

  /** Onda di luce che si allarga da un punto della finestra. I pallini si accendono al suo passaggio, senza spostarsi. */
  pulse(x, y) {
    if (still.matches) return;
    this.waves = [...(this.waves ?? []).filter((w) => performance.now() - w.at < 1800), { x, y, at: performance.now() }];
    this.touched = performance.now() + 400;
  }

  /** Posizione del cursore nella finestra, o null quando esce. */
  point(e) {
    if (!e) { this.pointer = null; this.prev = null; return; }
    const b = this.canvas.getBoundingClientRect();
    this.pointer = { x: e.clientX - b.left, y: e.clientY - b.top };
    this.touched = performance.now();
  }

  /** Avanza l'apertura di LiveGen. Restituisce true finché qualcosa si muove. */
  part(dt, now) {
    const to = this.plain || (this.liveGen && this.frame && !this.final) ? 1 : 0;
    const step = still.matches ? 1 : dt / (to ? 2.2 : 1.6);
    this.open = to > this.open ? Math.min(1, this.open + step) : Math.max(0, this.open - step);
    this.mix = still.matches ? 1 : smooth((now - this.mixAt) / 1100);
    return this.open !== to || (this.open > 0 && this.mix < 1);
  }

  destroy() { cancelAnimationFrame(this.raf); this.resizer.disconnect(); this.dead = true; }

  loop(now) {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    // Fuori schermo non si disegna: durante la generazione CPU e GPU servono al modello.
    if (!this.w || document.hidden || this.paused || this.held) return;
    // Durante la generazione la GPU serve al modello: 30 fps in attesa, pieni solo nella rivelazione.
    // Mentre il cursore muove i pallini serve invece tutta la fluidità.
    const busy = this.open > 0 && this.open < 1 || this.open === 1 && !this.mixed;
    const slow = still.matches ? 500 : busy ? 0 : now - (this.touched ?? -1e4) < 1600 ? 0 : 31;
    if (!this.final && now - (this.last ?? 0) < slow) return;
    const dt = Math.min(0.1, (now - (this.last ?? now)) / 1000);
    this.last = now;
    // Tutto aperto e fermo: l'immagine è già sulla tela, non serve ridisegnarla.
    if (this.open === 1 && this.mixed && this.liveGen && this.drawn === this.frame && !this.plain) return;
    this.draw(still.matches ? 0 : (now - this.start) / 1000, dt, now);
  }

  draw(t, dt, now) {
    const { ctx, w, h, cols, rows, color, target } = this;
    const { over } = this;
    const gx = w / (cols - over * 2), gy = h / (rows - over * 2), unit = Math.min(gx, gy);
    this.shown += (this.progress - this.shown) * Math.min(1, dt * 1.6);
    if (!this.ambient) this.mixed = !this.part(dt, now);
    const opening = this.open > 0;
    if (opening && !this.layer) this.prepareLayers();
    const weave = this.final && !this.plain;
    const reveal = weave ? (now - this.revealAt) / this.duration : 0;
    const ease = Math.min(1, dt * (this.final ? 7 : 2.6));
    const fade = Math.min(1, (now - this.start) / 700);
    ctx.clearRect(0, 0, w, h);

    if (this.ambient) {
      // Il cursore è seguito con ritardo e la reazione cresce e svanisce piano.
      this.glow += ((this.pointer ? 1 : 0) - this.glow) * Math.min(1, dt * 1.8);
      if (this.pointer) {
        this.at ??= { ...this.pointer };
        const lag = Math.min(1, dt * 3);
        this.at.x += (this.pointer.x - this.at.x) * lag;
        this.at.y += (this.pointer.y - this.at.y) * lag;
      } else if (this.glow < 0.01) this.at = null;
    }

    // Quanto si è mosso il cursore dall'ultimo fotogramma: è la spinta che trascina i pallini.
    let mx = 0, my = 0;
    if (this.pointer && !still.matches) {
      if (this.prev) { mx = this.pointer.x - this.prev.x; my = this.pointer.y - this.prev.y; }
      const len = Math.hypot(mx, my);
      if (len > 70) { mx *= 70 / len; my *= 70 / len; }
      this.prev = { ...this.pointer };
    }
    const pushing = mx || my;
    const reach = this.ambient ? 7200 : 3600;
    const { body } = this;
    const { stage: box, quiet, area } = this.measure?.() ?? {};
    const from = this.sceneFrom ?? 0; // le scene partono dopo l'apertura
    let formed = this.scenes?.length && box && t >= from ? this.playScene(t - from, box.w, box.h) : 0;
    if (this.next) {
      const gone = still.matches || !this.formed ? 1 : (now - this.leaveAt) / 550;
      formed = Math.min(formed, this.formed ?? 0) * (1 - smooth(gone));
      if (gone >= 1) { this.scenes = this.next; this.next = null; this.formed = formed = 0; if (from !== Infinity) this.sceneFrom = Math.max(from, t); }
    } else this.formed = formed;
    const waves = this.waves?.filter((q) => now - q.at < 1800).map((q) => ({ ...q, front: (now - q.at) * 1.05, left: 1 - smooth((now - q.at) / 1800) }));
    const dots = [];
    for (let y = 0, i = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++, i++) {
        const u = x / cols, v = y / rows, o = i * 3;
        if (target) {
          for (let c = 0; c < 3; c++) color[o + c] += (target[i * 4 + c] - color[o + c]) * ease;
        } else {
          paletteAt(u * 0.34 + v * 0.26 + Math.sin(t * 0.35 + v * 3) * 0.1 + t * 0.035, color, o);
        }
        // Rumore deformato da altro rumore: scorre come fumo, senza ripetizioni riconoscibili.
        // Assi ruotati: le masse non si allineano alla griglia dei pallini.
        const gx1 = x * this.gap / 13, gy1 = y * this.gap / 13;
        const z = this.ambient ? 0.62 : 1; // sullo sfondo le masse sono più ampie
        const nx = this.phase + (gx1 * 0.066 - gy1 * 0.05) * z, ny = (gx1 * 0.05 + gy1 * 0.066) * z;
        const n1 = noise(nx + t * 0.22, ny - t * 0.13);
        const n2 = noise(nx * 1.2 - ny * 1.7 - t * 0.17 + n1 * 1.8 + 40, nx * 1.7 + ny * 1.2 + t * 0.2 + n1 * 1.2);
        const wave = smooth((n1 * 0.62 + n2 * 0.38 - 0.24) / 0.54);
        let px = (x - over + 0.5) * gx, py = (y - over + 0.5) * gy, r, alpha;

        // Molla smorzata: il cursore trascina, il pallino torna al suo posto oscillando appena.
        const b = i * 4;
        if (pushing) {
          const dx = px + body[b] - this.pointer.x + mx / 2, dy = py + body[b + 1] - this.pointer.y + my / 2;
          const near = Math.exp(-(dx * dx + dy * dy) * (0.6 + n2 * 0.9) / reach) * 3.4;
          body[b + 2] += mx * near; body[b + 3] += my * near;
          // Limite di velocità: lo spostamento resta sempre entro il margine fuori schermo.
          const speed = Math.hypot(body[b + 2], body[b + 3]);
          if (speed > 620) { body[b + 2] *= 620 / speed; body[b + 3] *= 620 / speed; }
        }
        if (body[b] || body[b + 1] || body[b + 2] || body[b + 3]) {
          body[b + 2] += (-body[b] * 34 - body[b + 2] * 6.5) * dt;
          body[b + 3] += (-body[b + 1] * 34 - body[b + 3] * 6.5) * dt;
          body[b] += body[b + 2] * dt; body[b + 1] += body[b + 3] * dt;
          if (Math.abs(body[b]) + Math.abs(body[b + 1]) + Math.abs(body[b + 2]) + Math.abs(body[b + 3]) < 0.02) body.fill(0, b, b + 4);
          px += body[b]; py += body[b + 1];
        }

        if (this.ambient) {
          r = unit * (0.058 + wave * 0.108);
          alpha = (0.22 + wave * 0.46) * fade;

          let kept = 0; // quanto la scena resta piena anche vicino al testo
          if (formed) {
            // La scena non ha un livello suo: gli stessi pallini si addensano dove c'è luce.
            // Il suo peso cala verso l'esterno in modo irregolare, così continua nello sfondo.
            const sx = (px - box.x) / box.w, sy = (py - box.y) / box.h;
            const far = Math.hypot((sx - 0.5) * 2, (sy - 0.5) * 1.75) + (n2 - 0.5) * 0.3;
            const weight = 1 - smooth((far - 0.5) / 0.5);
            const k = weight * smooth(formed * 1.6 - n2 * 0.6);
            if (k > 0.004 && sx >= 0 && sx < 1 && sy >= 0 && sy < 1) {
              if (box.clear) kept = k * box.clear;
              const { width, height } = this.stage.canvas;
              const lum = this.pixels[(Math.floor(sy * height) * width + Math.floor(sx * width)) * 4] / 255;
              const p = lum * (SHADES.length - 1), q = Math.min(SHADES.length - 2, Math.floor(p));
              const tint = k * Math.min(1, lum * 2.2);
              for (let c = 0; c < 3; c++) color[o + c] += (SHADES[q][c] + (SHADES[q + 1][c] - SHADES[q][c]) * (p - q) - color[o + c]) * tint;
              // Nelle ombre la trama di sfondo resta viva, solo più quieta.
              r += (r * 0.6 + unit * lum * 0.34 - r) * k;
              alpha += (Math.min(1, alpha * 0.6 + lum * 0.85) * fade - alpha) * k;
              const stir = Math.sin(k * Math.PI) * unit * 0.55, angle = n1 * 12 + t;
              px += Math.cos(angle) * stir; py += Math.sin(angle) * stir;
            }
          }
          let free = 1; // 0 dietro a un testo, 1 dove la trama è libera
          if (quiet) {
            // Dietro ai testi la trama quasi sparisce e attorno lascia spazio. La sfumatura è lunga, ovale e irregolare:
            // non deve leggersi come un'ombra attorno alla scritta.
            let calm = 1;
            for (const q of quiet) {
              const dx = Math.max(q.x - px, 0, px - q.x - q.w), dy = Math.max(q.y - py, 0, py - q.y - q.h);
              const away = Math.hypot(dx * 0.75, dy);
              // L'irregolarità cresce con la distanza: subito attorno alle lettere non deve passare nessun pallino acceso.
              calm = Math.min(calm, smooth((away + (n2 - 0.5) * q.reach * 0.4 * Math.min(1, away / 70) - 10) / q.reach));
            }
            free = calm;
            calm = Math.max(calm, kept);
            alpha *= 0.05 + 0.95 * calm;
            r *= 0.55 + 0.45 * calm;
          }
          if (area) {
            // Verso i bordi la trama si attenua piano, senza mai sparire: niente vuoti né stacchi.
            const rim = Math.min(px - area.x, area.x + area.w - px, py - area.y, area.y + area.h - py);
            const inner = smooth((rim + (n2 - 0.5) * 60) / 190);
            alpha *= 0.2 + 0.8 * inner;
            r *= 0.72 + 0.28 * inner;
          }
          if (this.at) {
            // Alone largo e irregolare: segue la trama, non disegna un cerchio.
            const d = Math.hypot(px - this.at.x, py - this.at.y) * (0.65 + n2 * 0.8);
            const near = Math.exp(-(d * d) / 42000) * this.glow * (0.35 + wave * 0.65) * (0.08 + 0.92 * free);
            r += near * unit * 0.07; alpha += near * 0.24;
          }
          if (waves) for (const q of waves) {
            const k = Math.exp(-(((Math.hypot(px - q.x, py - q.y) - q.front + n2 * 110) / 74) ** 2)) * q.left * (0.2 + 0.8 * free);
            if (k < 0.01) continue;
            r += unit * 0.17 * k; alpha += 0.6 * k * (alpha + 0.25);
            for (let c = 0; c < 3; c++) color[o + c] += (SHADES[3][c] - color[o + c]) * k * 0.7;
          }
          dots.push({ px, py, r, alpha, lift: 0, o });
          continue;
        }

        const grow = this.shown;
        r = unit * (0.14 + wave * (0.24 + grow * 0.08) + grow * 0.07);
        alpha = (0.5 + wave * 0.45 + grow * 0.1) * fade;
        if (target) {
          this.lum[i] += (target[i * 4 + 3] / 255 - this.lum[i]) * ease;
          r *= 0.72 + this.lum[i] * 0.56;
        }
        r = Math.min(r, unit * 0.41); // i pallini non si toccano mai: la trama resta leggibile
        px += (n2 - 0.5) * unit * 0.7;
        py += (n1 - 0.5) * unit * 0.7;
        // Nessun bordo netto: verso l'esterno i pallini si rimpiccioliscono e svaniscono, in modo irregolare.
        const ex = Math.abs(px / w - 0.5) * 2, ey = Math.abs(py / h - 0.5) * 2;
        const rim = (1 - Math.pow(ex ** 3.2 + ey ** 3.2, 1 / 3.2)) * Math.min(w, h) * 0.5;
        const edge = smooth((rim - n2 * this.rimSize * 0.42) / (this.rimSize * 0.72));
        r *= 0.35 + edge * 0.65;
        alpha *= edge;

        let lift = 0;
        if (opening) {
          // I pallini si fanno da parte dal centro verso l'esterno: ognuno scivola via, si rimpicciolisce e svanisce,
          // e al suo posto resta l'immagine. Il bordo dell'apertura è irregolare, come il resto della trama.
          const hx = u - 0.5, hy = v - 0.5, far = Math.hypot(hx, hy) / 0.7071;
          const local = clamp((this.open + 0.05 - far * 0.5 - noise(u * 4 + 5, v * 4) * 0.13) / 0.42);
          this.openMask.data[i * 4 + 3] = smooth(local * 1.35 - 0.25) * 255;
          const away = local * local * (2 - local) * unit * 5, turn = Math.atan2(hy * h, hx * w) + (n1 - 0.5) * 1.1;
          px += Math.cos(turn) * away;
          py += Math.sin(turn) * away;
          r *= 1 - smooth(local * 1.2 - 0.2) * 0.85;
          alpha *= 1 - smooth(local * 1.6 - 0.6);
        }
        if (weave) {
          // Ogni zona si mescola in un momento diverso, guidata da diagonale e rumore.
          const delay = (u * 0.35 + v * 0.65) * 0.26 + noise(u * 4, v * 4) * 0.2 + hash(x, y) * 0.04;
          const local = clamp((reveal - delay) / 0.5);
          this.blurMask.data[i * 4 + 3] = smooth(local * 1.9) * 255;
          this.sharpMask.data[i * 4 + 3] = smooth(local * 1.5 - 0.5) * 255;
          const stir = Math.sin(local * Math.PI) * unit;
          const angle = noise(u * 3 + 9, v * 3) * 12 + t * 2.2;
          px += Math.cos(angle) * stir * 0.6;
          py += Math.sin(angle) * stir * 0.6;
          r += stir * 0.1;
          lift = stir / unit;
          alpha *= 1 - smooth(local * 1.35 - 0.35);
        }
        dots.push({ px, py, r, alpha, lift, o });
      }
    }

    if (opening) {
      if (this.before && this.mix < 1) this.blend(this.before, this.openMask);
      ctx.globalAlpha = this.before ? this.mix : 1;
      this.blend(this.frame, this.openMask);
      ctx.globalAlpha = 1;
      this.drawn = this.frame;
    }
    if (weave) {
      // Sotto affiora l'immagine sfocata, poi quella nitida; sopra, i pallini si sciolgono.
      this.blend(this.soft, this.blurMask);
      this.blend(this.final, this.sharpMask);
    }
    for (const d of dots) {
      if (d.alpha < 0.01 || d.px < -d.r || d.py < -d.r || d.px > w + d.r || d.py > h + d.r) continue;
      // Sul fondo chiaro la trama va scurita per restare leggibile.
      const up = light.matches ? -34 : d.lift * 22;
      ctx.globalAlpha = clamp(d.alpha);
      ctx.fillStyle = `rgb(${(color[d.o] + up) | 0},${(color[d.o + 1] + up) | 0},${(color[d.o + 2] + up) | 0})`;
      ctx.beginPath(); ctx.arc(d.px, d.py, d.r, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (reveal >= 1 || (this.plain && this.open === 1 && this.mixed)) { this.destroy(); this.done?.(); }
  }
}
