// Apertura animata: la trama si accende dal centro, percorsa da onde di luce; poi la luce si richiude verso il centro.
// I pallini della trama non si spostano mai, così la griglia non si deforma: viaggiano solo quelli che formano la sfera.
// Il palco resta vuoto: la sfera ruota da sola, si stringe e viene assorbita dai pallini del simbolo, mentre da lei
// esce il flusso che scrive il nome. Il logo finito resta solo per un momento, poi vola nel menu.
// Nessuna dissolvenza fra animazione e logo: sono i pallini stessi a crescere fino a diventare la forma finale.
// Ogni fotogramma dipende solo dal tempo t: l'animazione si può ricalcolare in qualsiasi punto.
import { SHADES, light, still, clamp, smooth, hash, noise, paletteAt } from '/dots.js';
import { LOGO } from '/logo.js';
import { play } from '/sound.js';

const T = { gather: 0.6, shrink: 2.15, absorb: 2.75, write: 2.3, hand: 4.25, leave: 4.85, end: 6.0 };
const GROW = { from: 2.3, to: 5.6, by: 0.05 }; // il logo si avvicina mentre si scrive e sta ancora rallentando quando parte
const SPIN = 1.2, REACH = 0.36, PULL = 0.9, DIM = 0.2; // curva del volo; tempo in cui la luce si richiude; durata del volo; spegnimento di un pallino
const HOP = 3.05; // l'ultimo pallino lascia la sfera e diventa il puntino della «i»
const SHRINK = 1.0, TRAVEL = 0.85, SPREAD = 0.42; // durata del restringimento, del volo di un pallino, della scrittura
// Partitura: ogni suono nasce da un passaggio visivo, quindi restano insieme anche se cambiano i tempi.
const SCORE = [
  [0, 'wake'], [T.gather + REACH + PULL * 0.75, 'sphere'], [T.write + 0.2, 'write'],
  [T.write + TRAVEL + SPREAD + 0.48, 'logo'], [T.leave, 'flight'], [T.end - 0.22, 'dock'],
];
const inOut = (v) => { v = clamp(v); return v < 0.5 ? 4 * v ** 3 : 1 - (-2 * v + 2) ** 3 / 2; };
// Parte e arriva senza strappi (velocità e accelerazione nulle), con la frenata più lunga della partenza.
const glide = (u, tail) => { const v = 1 - (1 - clamp(u)) ** tail; return v ** 3 * (v * (v * 6 - 15) + 10); };
const mix = (a, b, f) => a + (b - a) * f;
const rgb = (css) => css.trim().match(/[\da-f]{2}/gi).map((h) => parseInt(h, 16));
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export class Splash {
  constructor(canvas, field) {
    Object.assign(this, { canvas, field, ctx: canvas.getContext('2d') });
    this.shapes = LOGO.words.map(({ d, m }) => { const p = new Path2D(); p.addPath(new Path2D(d), new DOMMatrix(m)); return p; });
    this.words = new Path2D();
    this.shapes.forEach((p) => this.words.addPath(p));
    this.layout();
  }

  layout() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h || (w === this.w && h === this.h)) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    Object.assign(this, { w, h, dpr });
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    const css = getComputedStyle(document.documentElement);
    this.bg = css.getPropertyValue('--bg'); this.text = rgb(css.getPropertyValue('--text')); this.mark = rgb(css.getPropertyValue('--mark'));

    // Stessa griglia della home: alla fine le due trame coincidono.
    const gap = 13, cols = this.cols = Math.max(4, Math.round(w / gap)), rows = this.rows = Math.max(4, Math.round(h / gap));
    this.gx = w / cols; this.gy = h / rows;
    this.taken = new Uint8Array(cols * rows); // pallini che diventano particelle della sfera

    const lw = Math.min(660, w * 0.66), k = lw / LOGO.w;
    this.home = { x: (w - lw) / 2, y: h / 2 - LOGO.h * k / 2, k };
    this.sphere = this.sphereParticles();
    this.letters = this.letterParticles(k);
  }

  /** Un pallino dello sfondo, scelto a caso, da cui parte una particella. */
  origin(seed) {
    const x = Math.floor(hash(seed, 3.7) * this.cols), y = Math.floor(hash(seed, 9.1) * this.rows);
    this.taken[y * this.cols + x] = 1;
    return { ox: (x + 0.5) * this.gx, oy: (y + 0.5) * this.gy };
  }

  /** Quando la luce che si richiude raggiunge un punto dello sfondo. */
  leaves(x, y) { return T.gather + (1 - Math.hypot(x - this.w / 2, y - this.h / 2) / (Math.hypot(this.w, this.h) / 2)) * REACH; }

  /** Aspetto di un pallino fermo della trama: le onde cambiano misura, luce e colore, mai la posizione. */
  mesh(px, py, t) {
    const { w, h, gx, gy } = this, unit = Math.min(gx, gy), x = px / gx, y = py / gy, c = [0, 0, 0];
    // Assi ruotati e deformati: onde morbide, senza macchie squadrate allineate alla griglia.
    const u = x * 0.052 - y * 0.041, v = x * 0.041 + y * 0.052;
    const n1 = noise(u + t * 1.1, v - t * 0.75), n2 = noise(u * 1.2 - v * 1.1 - t * 0.9 + n1 * 1.8 + 40, u * 1.1 + v * 1.2 + t * 1.1 + n1 * 1.2);
    const front = t * 1500 - Math.hypot(px - w / 2, py - h / 2) - n2 * 120, lit = smooth(front / 170);
    const wave = smooth((n1 * 0.6 + n2 * 0.4 - 0.26) / 0.48), spark = Math.exp(-(((front - 90) / 90) ** 2));
    paletteAt(px / w * 0.34 + py / h * 0.26 + n1 * 0.18 + t * 0.12, c, 0);
    return { r: unit * (0.05 + wave * 0.15 + spark * 0.1), alpha: (0.16 + wave * 0.6 + spark * 0.4) * lit, c };
  }

  /** Centro e raggio della sfera: prima in mezzo allo schermo, poi esattamente sul simbolo. */
  ball(t) {
    const { w, h, home } = this, e = inOut((t - T.shrink) / SHRINK), half = LOGO.h / 2;
    const big = Math.min(w, h) * 0.235 * (1 + 0.025 * Math.sin(t * 2.6) * (1 - e));
    return { x: mix(w / 2, home.x + half * home.k, e), y: mix(h / 2, home.y + half * home.k, e), R: mix(big, half * home.k * 0.93, e), e };
  }

  sphereParticles() {
    const N = 760, list = [], half = LOGO.h / 2;
    for (let i = 0; i < N; i++) {
      const y = 1 - (i + 0.5) / N * 2, r = Math.sqrt(1 - y * y), a = i * GOLDEN;
      // Partono prima i pallini lontani, che hanno più strada: arrivano tutti quasi insieme.
      const o = this.origin(i), from = this.leaves(o.ox, o.oy);
      const p = { dir: [Math.cos(a) * r, y, Math.sin(a) * r], from, seed: hash(i, 2), ...o, look: this.mesh(o.ox, o.oy, from) }; // parte identico al pallino che era
      // Ogni particella finisce nel pallino del simbolo più vicino: percorsi brevi, nessun affollamento.
      const [sx, sy] = this.spin(p.dir, T.absorb + 0.4), X = half + sx * half * 0.93, Y = half + sy * half * 0.93;
      p.slot = LOGO.dots.reduce((best, d, j) => { const q = Math.hypot(d[0] - X, d[1] - Y) - d[2] * 0.5; return q < best.q ? { q, j } : best; }, { q: Infinity }).j;
      p.absorb = T.absorb + p.seed * 0.25 + (LOGO.dots[p.slot][0] / LOGO.h) * 0.12;
      list.push(p);
    }
    this.fed = LOGO.dots.map((_, j) => list.filter((p) => p.slot === j).length);
    return list;
  }

  letterParticles(k) {
    const list = [], probe = document.createElement('canvas').getContext('2d');
    const left = LOGO.words[0].m[4], span = LOGO.w - left;
    const s = 3.8 / k;
    this.shapes.forEach((shape) => {
      for (let y = s / 2; y < LOGO.h + 2; y += s) for (let x = left; x < LOGO.w + 2; x += s) {
        if (!probe.isPointInPath(shape, x, y)) continue;
        const id = 5000 + list.length, u = (x - left) / span, seed = hash(id, 6);
        const from = T.write + u * SPREAD + hash(id, 5) * 0.22;
        // Nasce sulla superficie della sfera, dal lato rivolto alla scritta.
        const b = this.ball(from), a = (hash(id, 7) - 0.5) * 2.5, d = b.R * (0.55 + hash(id, 8) * 0.45);
        list.push({ tx: x, ty: y, u, from, seed, s, ox: b.x + Math.cos(a) * d, oy: b.y + Math.sin(a) * d, bend: (seed - 0.5) * 70 + Math.sin(a) * 26 });
      }
    });
    return list;
  }

  /** La sfera gira a velocità costante e rallenta fino a fermarsi mentre diventa il simbolo. */
  spin([x, y, z], t) {
    const D = T.absorb + 0.4 - T.shrink, u = clamp((t - T.shrink) / D);
    const a = 1.5 * (Math.min(t, T.shrink) + D * (u - u * u / 2)) + 0.6, tilt = 0.42;
    const X = x * Math.cos(a) + z * Math.sin(a), Z = z * Math.cos(a) - x * Math.sin(a);
    return [X, y * Math.cos(tilt) - Z * Math.sin(tilt), y * Math.sin(tilt) + Z * Math.cos(tilt)];
  }

  /** Il logo avanza verso chi guarda: un solo movimento lento, che non si ferma prima del volo. */
  push(t) { return still.matches ? 1 : 1 + GROW.by * glide((t - GROW.from) / (GROW.to - GROW.from), 1.3); }

  /** Dove si trova il logo: avvicinamento e volo sono sommati, così il passaggio dall'uno all'altro non si vede. */
  place(t, dock) {
    const s = this.push(t), { w, h, home } = this, e = dock ? glide((t - T.leave) / (T.end - T.leave), 1.6) : 0;
    const x = w / 2 + (home.x - w / 2) * s, y = h / 2 + (home.y - h / 2) * s, width = LOGO.w * home.k * s;
    return dock ? { x: mix(x, dock.left, e), y: mix(y, dock.top, e), width: mix(width, dock.width, e) } : { x, y, width };
  }

  dot(x, y, r, c, alpha) {
    if (alpha < 0.012 || r < 0.05) return;
    const { ctx } = this;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
  }

  draw(t) {
    this.layout();
    const { ctx, w, h, dpr, home } = this;
    if (!w) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = this.bg; ctx.fillRect(0, 0, w, h);
    if (still.matches || t >= T.hand) return this.logo(t);
    this.background(t);
    const s = this.push(t);
    ctx.save();
    ctx.translate(w / 2 * (1 - s), h / 2 * (1 - s)); ctx.scale(s, s);
    this.drawSphere(t); this.drawLetters(t); this.drawTittle(t);
    ctx.restore();
  }

  /** Sfera, e simbolo che cresce esattamente di quanto assorbe. */
  drawSphere(t) {
    const { home, mark } = this, b = this.ball(t), shade = light.matches ? -34 : 0;
    const eaten = new Float32Array(LOGO.dots.length);
    for (const p of this.sphere) {
      if (t < p.from) continue;
      const e = inOut((t - p.from) / PULL), g = inOut((t - p.absorb) / 0.5);
      eaten[p.slot] += g;
      if (g >= 1) continue;
      const [dx, dy, dz] = this.spin(p.dir, t);
      // La superficie respira: un'onda di rumore la increspa mentre ruota.
      const swell = 1 + (noise(p.dir[0] * 2 + t * 0.9 + 7, p.dir[1] * 2 + p.dir[2] * 2 + 7) - 0.5) * 0.09 * (1 - b.e);
      const lens = 1 + dz * 0.12 * (1 - b.e), sx = b.x + dx * b.R * swell * lens, sy = b.y + dy * b.R * swell * lens;
      const a = e * SPIN, q = 1 - e, ox = (p.ox - sx) * q, oy = (p.oy - sy) * q;
      let x = sx + ox * Math.cos(a) - oy * Math.sin(a), y = sy + ox * Math.sin(a) + oy * Math.cos(a);
      const lit = clamp(0.5 - dx * 0.36 - dy * 0.42 + dz * 0.34), depth = (dz + 1) / 2;
      let r = mix(p.look.r, mix(0.8, 4, depth * 0.45 + lit * 0.55) * mix(1, 0.72, b.e), e), alpha = mix(p.look.alpha, 0.16 + depth * 0.84, e);
      const v = lit * (SHADES.length - 1), n = Math.min(SHADES.length - 2, Math.floor(v)), tint = smooth(b.e * 1.2 - 0.2);
      const c = SHADES[n].map((s, i) => mix(mix(p.look.c[i], mix(s, SHADES[n + 1][i], v - n), e) + shade, mark[i], tint));
      const [tx, ty] = LOGO.dots[p.slot];
      x = mix(x, home.x + tx * home.k, g); y = mix(y, home.y + ty * home.k, g);
      alpha = mix(alpha, 1, g); r *= 1 - g * 0.55;
      this.dot(x, y, r, c, alpha);
    }
    LOGO.dots.forEach(([x, y, r], j) => {
      const part = this.fed[j] ? eaten[j] / this.fed[j] : smooth((t - T.absorb - 0.2) / 0.5);
      if (part > 0) this.dot(home.x + x * home.k, home.y + y * home.k, r * home.k * Math.sqrt(part), mark, 1);
    });
  }

  /** Lettere: i pallini si posano e si gonfiano, contenuti dalla forma, finché la riempiono del tutto. */
  drawLetters(t) {
    const { ctx, home, text } = this, shade = light.matches ? -34 : 0;
    const settled = new Path2D();
    let any = false;
    for (const p of this.letters) {
      if (t < p.from) continue;
      const e = inOut((t - p.from) / TRAVEL);
      const fill = smooth((t - T.write - TRAVEL - p.u * SPREAD - 0.02) / 0.62);
      if (e >= 1) {
        const r = p.s * mix(0.4, 2, fill * fill);
        settled.moveTo(p.tx + r, p.ty); settled.arc(p.tx, p.ty, r, 0, 6.2832);
        any = true;
        continue;
      }
      const tx = home.x + p.tx * home.k, ty = home.y + p.ty * home.k, arc = Math.sin(e * Math.PI) * (1 - e * 0.5);
      const near = smooth((e - 0.45) / 0.55), born = smooth((t - p.from) / 0.22);
      const c = SHADES[1 + Math.floor(p.seed * 2)].map((v, i) => mix(v + shade, text[i], near));
      this.dot(mix(p.ox, tx, e), mix(p.oy, ty, e) + p.bend * arc, mix(1.9, p.s * home.k * 0.4, near) * born, c, mix(0.85, 1, near));
    }
    if (!any) return;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.translate(home.x, home.y); ctx.scale(home.k, home.k);
    ctx.clip(this.words);
    ctx.fillStyle = `rgb(${text})`;
    ctx.fill(settled);
    ctx.restore();
  }

  /** Il puntino della «i» nasce dal pallino all'estremità della sfera, sulla sua stessa fila: scorre fino al suo posto e prende il colore delle lettere. */
  drawTittle(t) {
    if (t < HOP) return;
    const { home, mark, text } = this, [tx, ty, tr] = LOGO.tittle, e = inOut((t - HOP) / 0.9);
    const from = LOGO.dots.filter((d) => d[1] === ty).at(-1);
    const x = mix(from[0], tx, e), y = ty - Math.sin(e * Math.PI) * 14, r = mix(from[2], tr, smooth((e - 0.3) / 0.7));
    const c = mark.map((v, i) => mix(v, text[i], smooth((e - 0.35) / 0.6)));
    this.dot(home.x + x * home.k, home.y + y * home.k, r * home.k, c, 1);
  }

  /** Sfondo: la trama ferma, percorsa dalle onde; la luce si richiude verso il centro e la spegne al suo passaggio. */
  background(t) {
    if (t > T.gather + REACH + DIM) return;
    const { cols, rows, gx, gy } = this, shade = light.matches ? -34 : 0;
    for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
      const px = (x + 0.5) * gx, py = (y + 0.5) * gy, past = t - this.leaves(px, py);
      if (past >= DIM || (this.taken[i] && past >= 0)) continue;
      const { r, alpha, c } = this.mesh(px, py, t), left = 1 - smooth(past / DIM);
      if (alpha > 0) this.dot(px, py, r * (0.4 + 0.6 * left), c.map((v) => v + shade), alpha * left);
    }
  }

  /** Logo finito, fermo al centro. */
  logo(t) {
    const { ctx, dpr } = this, { x, y, width } = this.place(t), k = width / LOGO.w;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
    for (const [cx, cy, r] of LOGO.dots) this.dot(cx, cy, r, this.mark, 1);
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgb(${this.text})`;
    ctx.fill(this.words);
    this.dot(...LOGO.tittle, this.text, 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /**
   * Dal logo completo fino al menu. Lo muove il compositore, non questo codice: resta fluido anche mentre la home si avvia.
   * Due copie sulla stessa traiettoria, nitide una da grande e l'altra da piccola, si danno il cambio a metà strada.
   */
  fly(box) {
    if (still.matches) return box.animate({ opacity: [1, 0] }, { duration: 250, fill: 'both' }).finished;
    const real = document.querySelector('.logo'), dock = real.getBoundingClientRect();
    const veil = document.createElement('div');
    veil.className = 'veil';
    const [big, small] = [LOGO.w * this.home.k * (1 + GROW.by), dock.width].map((width) => {
      const el = real.cloneNode(true);
      el.setAttribute('class', 'flight');
      el.style.width = `${width}px`; el.style.height = `${width * LOGO.h / LOGO.w}px`;
      return el;
    });
    box.replaceChildren(veil, big, small);
    const span = T.end - T.hand, steps = Math.round(span * 60), flight = (T.end - T.leave) * 1000, wait = (T.leave - T.hand) * 1000;
    const path = (el) => el.animate({ transform: Array.from({ length: steps + 1 }, (_, i) => {
      const { x, y, width } = this.place(T.hand + i / steps * span, dock);
      return `translate3d(${x}px, ${y}px, 0) scale(${width / parseFloat(el.style.width)})`;
    }) }, { duration: span * 1000, fill: 'both' });
    const fade = (el, from, to, delay, duration) => el.animate({ opacity: [from, to] }, { delay: wait + delay, duration, easing: 'ease-in-out', fill: 'both' });
    const flights = [path(big), path(small)];
    fade(small, 0, 1, flight * 0.36, flight * 0.12);
    fade(big, 1, 0, flight * 0.48, 60);
    fade(veil, 1, 0, 120, 720);
    // Menu ridotto alle icone: atterra solo il simbolo, il nome svanisce appena parte.
    if (document.body.classList.contains('rail')) for (const el of [big, small]) fade(el.querySelector('.words'), 1, 0, 0, flight * 0.34);
    return Promise.all(flights.map((a) => a.finished));
  }
}

/** Mostra l'apertura una volta per sessione. */
export function openSplash(field) {
  const box = document.querySelector('#splash');
  let t = 0, last = 0, done = false, guard;
  // L'apertura arriva sempre in fondo: tasti e clic non la saltano e non raggiungono l'app che sta sotto.
  const hush = (e) => { e.stopImmediatePropagation(); if (!e.metaKey) e.preventDefault(); };
  const INPUT = ['keydown', 'keypress', 'keyup', 'beforeinput', 'pointerdown', 'mousedown', 'click'];
  const close = () => {
    if (done) return;
    done = true;
    clearTimeout(guard);
    INPUT.forEach((type) => removeEventListener(type, hush, true));
    box.remove(); document.body.classList.remove('splashing');
    field.held = false;
    if (field.sceneFrom === Infinity) field.sceneFrom = (performance.now() - field.start) / 1000 + 0.6;
  };
  let seen = false;
  try { seen = sessionStorage.getItem('splash') === '1'; sessionStorage.setItem('splash', '1'); } catch { /* memoria non disponibile */ }
  if (seen) return close();

  let splash;
  try { splash = new Splash(box.firstElementChild, field); } catch (e) { console.error(e); return close(); }
  // Finestra coperta o ridotta: le animazioni si fermano, ma l'interfaccia deve comunque comparire.
  guard = setTimeout(close, 9000);
  field.held = true;
  field.sceneFrom = Infinity;
  if (still.matches) t = T.hand - 0.9;
  INPUT.forEach((type) => addEventListener(type, hush, true));
  // Con i movimenti ridotti resta solo il suono del logo.
  const score = SCORE.filter(([at, name]) => (still.matches ? name === 'logo' : at >= t));
  const cue = (until) => { while (score.length && score[0][0] <= until) { const [at, name] = score.shift(); play(name, { after: Math.max(0, at - t) }); } };
  const frame = (now) => {
    if (done) return;
    // Tempo accumulato a piccoli passi: un avvio lento non fa saltare pezzi di animazione.
    t += last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    cue(t + 0.03);
    if (t >= T.hand) {
      cue(Infinity); // da qui il tempo è quello reale
      box.classList.add('leaving');
      setTimeout(() => {
        if (done) return;
        field.held = false;
        field.sceneFrom = (performance.now() - field.start) / 1000 + 0.9;
      }, still.matches ? 0 : (T.leave - T.hand) * 1000);
      try { splash.fly(box).then(close, close); } catch (e) { console.error(e); close(); }
      return;
    }
    try { splash.draw(t); } catch (e) { console.error(e); return close(); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
