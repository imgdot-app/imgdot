// Suoni dell'app: tutti sintetizzati sul momento, nessun file audio.
// Il timbro guarda alle console dei primi anni 2000: bordoni scuri, metallo freddo, vento cavo, spazio profondo.
// La misura invece è quella di un'app: suoni brevi e discreti, solo dove c'è una risposta da dare. Mai scale, melodie o note che scivolano verso l'alto.
// Le note sono solo Re, La, Do e Mi: nessuna terza, quindi né allegro né triste, ma sospeso.
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const D2 = 38, A2 = 45, D3 = 50, A3 = 57, C4 = 60, D4 = 62, E4 = 64, A4 = 69, D5 = 74, E5 = 76, A5 = 81;

export class Kit {
  constructor(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    // Un velo sugli acuti: scuro e morbido, come l'audio di quegli anni.
    const veil = this.filter('lowpass', 6400, 0.5);
    this.master.connect(veil); veil.connect(ctx.destination);
    this.room = ctx.createConvolver();
    this.room.buffer = this.space(3.4);
    this.room.connect(this.master);
    // Eco: rimbalza fra i due lati e si scurisce a ogni ripetizione. Dà profondità senza alzare il volume.
    this.echo = ctx.createGain();
    const sides = [[0.21, -0.75], [0.29, 0.75]].map(([time, pan]) => {
      const d = ctx.createDelay(1), f = this.filter('lowpass', 1500, 0.4), p = ctx.createStereoPanner();
      d.delayTime.value = time; p.pan.value = pan;
      d.connect(f); f.connect(p); p.connect(this.master); p.connect(this.room);
      return { d, f };
    });
    this.echo.connect(sides[0].d);
    sides.forEach(({ f }, i) => { const back = ctx.createGain(); back.gain.value = 0.42; f.connect(back); back.connect(sides[1 - i].d); });
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
  }

  filter(type, freq, q) { const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; }

  /** Riverbero: uno spazio grande e buio. La coda perde presto gli acuti e resta lontana. */
  space(seconds) {
    const rate = this.ctx.sampleRate, size = Math.round(rate * seconds), buffer = this.ctx.createBuffer(2, size, rate), wait = rate * 0.022;
    for (let c = 0; c < 2; c++) {
      const out = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < size; i++) {
        const u = i / size;
        low += ((Math.random() * 2 - 1) - low) * (0.2 * (1 - u) ** 3 + 0.02);
        out[i] = i < wait ? 0 : low * Math.min(1, (i - wait) / (rate * 0.05)) * (1 - u) ** 3;
      }
    }
    return buffer;
  }

  /** Uscita di un suono: posizione nello spazio, quantità di riverbero e di eco. */
  strip(pan = 0, wet = 0.3, echo = 0) {
    const { ctx } = this, input = ctx.createGain(), place = ctx.createStereoPanner(), send = ctx.createGain();
    place.pan.value = pan; send.gain.value = wet;
    input.connect(place); place.connect(this.master); place.connect(send); send.connect(this.room);
    if (echo) { const e = ctx.createGain(); e.gain.value = echo; place.connect(e); e.connect(this.echo); }
    return { input, pan: place.pan };
  }

  /** Volume che sale morbido e si spegne da solo, senza clic. */
  swell(t, peak, attack, decay, out) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay / 6);
    g.connect(out);
    return g;
  }

  /** Metallo: due onde che si modulano con un rapporto irregolare. L'attacco è freddo, poi resta solo il corpo. */
  metal(note, t, { gain = 0.04, attack = 0.008, decay = 0.4, edge = 0.8, ratio = 2.76, pan = 0, wet = 0.35, echo = 0 } = {}) {
    const { ctx } = this, { input } = this.strip(pan, wet, echo), f = hz(note), end = t + attack + decay * 1.5 + 0.05;
    const body = this.swell(t, gain, attack, decay, input), bite = ctx.createGain(), mod = ctx.createOscillator();
    bite.gain.setValueAtTime(f * edge, t); bite.gain.setTargetAtTime(0, t, decay / 9);
    mod.frequency.value = f * ratio; mod.connect(bite); mod.start(t); mod.stop(end);
    for (const drift of [-3, 3]) {
      const o = ctx.createOscillator();
      o.frequency.value = f; o.detune.value = drift; bite.connect(o.frequency);
      o.connect(body); o.start(t); o.stop(end);
    }
  }

  /** Tocco: un clic sordo e filtrato, più materia che nota. */
  tap(t, { freq = 900, gain = 0.1, decay = 0.05, wet = 0.15 } = {}) {
    const { input } = this.strip(0, wet), src = this.ctx.createBufferSource(), f = this.filter('bandpass', freq, 2.2);
    src.buffer = this.noise; src.connect(f); f.connect(this.swell(t, gain, 0.003, decay, input));
    src.start(t, Math.random()); src.stop(t + decay * 1.5 + 0.03);
  }

  /** Impatto: un colpo sordo e profondo, sentito più che udito. L'ottava sopra lo rende presente anche sugli altoparlanti piccoli. */
  thud(t, { gain = 0.1, from = 120, to = 55, decay = 0.6, wet = 0.3 } = {}) {
    const { input } = this.strip(0, wet);
    for (const [k, level] of [[1, 1], [2, 0.4]]) {
      const o = this.ctx.createOscillator();
      o.frequency.setValueAtTime(from * k, t); o.frequency.exponentialRampToValueAtTime(to * k, t + 0.16);
      o.connect(this.swell(t, gain * level, 0.012, decay, input)); o.start(t); o.stop(t + decay * 1.5 + 0.05);
    }
  }

  /** Vento: un soffio cavo, che si apre e si richiude. */
  wind(t, length, { from = 200, to = 700, gain = 0.1, peak = 0.5, pan = [0, 0], wet = 0.5 } = {}) {
    const { ctx } = this, s = this.strip(pan[0], wet), src = ctx.createBufferSource(), g = ctx.createGain();
    const chain = [this.filter('bandpass', from, 1.6), this.filter('lowpass', from * 1.5, 0.5), this.filter('lowpass', from * 1.5, 0.5)];
    chain.forEach((f, i) => { const k = i ? 1.5 : 1; f.frequency.setValueAtTime(from * k, t); f.frequency.exponentialRampToValueAtTime(to * k, t + length); });
    const N = 48, bell = Math.log(0.5) / Math.log(peak);
    g.gain.setValueCurveAtTime(Float32Array.from({ length: N + 1 }, (_, i) => gain * Math.sin(Math.PI * (i / N) ** bell) ** 2), t, length);
    s.pan.setValueAtTime(pan[0], t); s.pan.linearRampToValueAtTime(pan[1], t + length);
    src.buffer = this.noise; src.loop = true;
    src.connect(chain[0]); chain[0].connect(chain[1]); chain[1].connect(chain[2]); chain[2].connect(g); g.connect(s.input);
    src.start(t, Math.random()); src.stop(t + length + 0.02);
  }

  /** Bordone: onde ricche tenute al buio da un filtro che respira. */
  drone(notes, t, { gain = 0.03, attack = 1, hold = 1, release = 2, cut = [110, 480], wet = 0.4, spin = 0 } = {}) {
    const { ctx } = this, end = t + attack + hold + release, { input, pan } = this.strip(0, wet), g = ctx.createGain();
    const f = this.filter('lowpass', cut[0], 1.1), f2 = this.filter('lowpass', cut[0] * 2, 0.5);
    for (const [x, k] of [[f, 1], [f2, 2]]) {
      x.frequency.setValueAtTime(cut[0] * k, t); x.frequency.exponentialRampToValueAtTime(cut[1] * k, t + attack + hold); x.frequency.exponentialRampToValueAtTime(cut[0] * k, end);
    }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.setValueAtTime(gain, t + attack + hold); g.gain.linearRampToValueAtTime(0, end);
    f.connect(f2); f2.connect(g); g.connect(input);
    for (const n of notes) for (const side of [-1, 1]) {
      const o = ctx.createOscillator(), p = ctx.createStereoPanner();
      o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = side * 4; p.pan.value = side * 0.6;
      o.connect(p); p.connect(f); o.start(t); o.stop(end + 0.02);
    }
    if (spin) {
      // Gira nello spazio insieme alla sfera e rallenta con lei.
      const o = ctx.createOscillator(), depth = ctx.createGain();
      o.frequency.setValueAtTime(spin, t); o.frequency.linearRampToValueAtTime(spin * 0.3, end);
      depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(0.7, t + attack); depth.gain.linearRampToValueAtTime(0, end);
      o.connect(depth); depth.connect(pan); o.start(t); o.stop(end);
    }
  }
}

/** Ogni suono riceve gli strumenti e l'istante in cui parte. */
export const SOUNDS = {
  /* ---------- Splash screen: un arco continuo, con un accento per ogni passaggio visivo ---------- */
  // Un bordone cresce dal silenzio mentre la trama si accende e si raccoglie.
  wake(k, t) {
    k.drone([D2, A2, D3], t, { gain: 0.024, attack: 2, hold: 1.9, release: 2.6, cut: [110, 600] });
    k.wind(t + 0.1, 1.9, { from: 190, to: 900, gain: 0.17, peak: 0.6, wet: 0.7 });
  },
  // La sfera si chiude con un colpo sordo e comincia a girare.
  sphere(k, t) {
    k.thud(t, { gain: 0.075, decay: 0.8, wet: 0.5 });
    k.drone([A3, E4], t, { gain: 0.011, attack: 0.4, hold: 0.5, release: 1.9, cut: [420, 1300], wet: 0.6, spin: 0.9 });
  },
  // Il flusso scrive il nome: scintille di metallo sparse, da sinistra a destra. Le altezze sono mescolate, non è una scala.
  write(k, t) {
    [E5, A4, D5, A5, E4, D5, A5, E5, A4, D5, E5, A5, D5].forEach((n, i, all) => {
      const u = i / (all.length - 1);
      k.metal(n, t + u * 0.95 + (i % 3) * 0.018, { gain: 0.012 + 0.006 * (i % 2), attack: 0.006, decay: 0.32, edge: 0.7, pan: -0.6 + u * 1.1, wet: 0.6, echo: 0.35 });
    });
  },
  // Il logo è completo: un rintocco scuro e ampio.
  logo(k, t) {
    k.thud(t, { gain: 0.085, from: 105, to: 49, decay: 1, wet: 0.45 });
    k.metal(D3, t, { gain: 0.05, attack: 0.02, decay: 2.2, edge: 1, wet: 0.6 });
    k.metal(A3, t + 0.02, { gain: 0.032, attack: 0.03, decay: 2.4, edge: 0.7, pan: -0.25, wet: 0.7, echo: 0.2 });
    k.metal(E4, t + 0.04, { gain: 0.022, attack: 0.05, decay: 2.6, edge: 0.6, pan: 0.25, wet: 0.8, echo: 0.3 });
  },
  // Il logo vola nel menu e si posa, con un tocco appena accennato.
  flight(k, t) { k.wind(t, 1.05, { from: 720, to: 230, gain: 0.17, peak: 0.45, pan: [0.05, -0.5], wet: 0.4 }); },
  dock(k, t) { k.tap(t, { freq: 640, gain: 0.08, decay: 0.05, wet: 0.2 }); k.metal(D4, t, { gain: 0.022, decay: 0.45, edge: 0.7, pan: -0.4, wet: 0.45, echo: 0.3 }); },

  /* ---------- Tocchi: rispondono al gesto e spariscono ---------- */
  // Il menu si riduce o si allarga: aria che si chiude o si apre dal lato sinistro, con un appoggio morbido quando arriva.
  fold(k, t) { k.wind(t, 0.32, { from: 1000, to: 260, gain: 0.13, peak: 0.35, pan: [-0.1, -0.6], wet: 0.18 }); k.metal(A3, t + 0.05, { gain: 0.022, attack: 0.02, decay: 0.26, edge: 0.7, pan: -0.45, wet: 0.2 }); },
  unfold(k, t) { k.wind(t, 0.36, { from: 260, to: 1100, gain: 0.13, peak: 0.5, pan: [-0.6, -0.1], wet: 0.18 }); k.metal(D4, t + 0.06, { gain: 0.022, attack: 0.025, decay: 0.32, edge: 0.7, pan: -0.25, wet: 0.22 }); },
  pick(k, t) { k.tap(t, { freq: 1100, gain: 0.09, decay: 0.03, wet: 0.06 }); k.metal(A4, t, { gain: 0.01, attack: 0.003, decay: 0.08, edge: 0.6, wet: 0.1 }); },
  open(k, t) { k.wind(t, 0.36, { from: 260, to: 1000, gain: 0.1, peak: 0.45, wet: 0.2 }); k.metal(A3, t + 0.03, { gain: 0.022, attack: 0.03, decay: 0.36, edge: 0.7, wet: 0.18, echo: 0.07 }); },
  close(k, t) { k.wind(t, 0.3, { from: 900, to: 240, gain: 0.09, peak: 0.3, wet: 0.16 }); k.metal(D3, t, { gain: 0.024, attack: 0.012, decay: 0.24, edge: 0.8, wet: 0.16 }); },

  /* ---------- Prima configurazione: gli stessi materiali dell'apertura, più vicini ---------- */
  // Un passo avanti: aria che si apre, con un appoggio scuro sotto.
  step(k, t) {
    k.thud(t, { gain: 0.034, from: 110, to: 73, decay: 0.34, wet: 0.25 });
    k.wind(t, 0.8, { from: 220, to: 820, gain: 0.11, peak: 0.4, wet: 0.45 });
    k.metal(A3, t + 0.05, { gain: 0.02, attack: 0.03, decay: 0.7, edge: 0.7, pan: -0.15, wet: 0.45, echo: 0.2 }); k.metal(E4, t + 0.11, { gain: 0.012, attack: 0.04, decay: 0.8, edge: 0.6, pan: 0.2, wet: 0.5, echo: 0.25 });
  },
  // Si entra nell'app: il bordone dell'apertura torna un'ultima volta e si dissolve mentre compare la home.
  enter(k, t) {
    k.drone([D2, A2, D3], t, { gain: 0.02, attack: 0.5, hold: 0.5, release: 2.4, cut: [130, 620], wet: 0.5 });
    k.wind(t, 1.5, { from: 200, to: 900, gain: 0.14, peak: 0.45, pan: [0.1, -0.3], wet: 0.6 });
    k.thud(t, { gain: 0.06, from: 105, to: 55, decay: 0.8, wet: 0.4 });
    k.metal(D4, t + 0.12, { gain: 0.02, attack: 0.04, decay: 1.5, edge: 0.7, pan: -0.2, wet: 0.6, echo: 0.3 });
  },

  /* ---------- Azioni ---------- */
  send(k, t) {
    k.thud(t, { gain: 0.05, from: 150, to: 82, decay: 0.24, wet: 0.12 });
    k.metal(A3, t, { gain: 0.034, attack: 0.01, decay: 0.5, edge: 0.9, wet: 0.25, echo: 0.22 }); k.metal(E4, t + 0.02, { gain: 0.016, attack: 0.02, decay: 0.55, edge: 0.7, pan: 0.2, wet: 0.35, echo: 0.25 });
    k.wind(t, 0.55, { from: 260, to: 1100, gain: 0.1, peak: 0.4, wet: 0.25 });
  },
  stop(k, t) { k.tap(t, { freq: 420, gain: 0.12, decay: 0.05, wet: 0.08 }); k.metal(D3, t, { gain: 0.042, attack: 0.008, decay: 0.3, edge: 1, wet: 0.16 }); k.wind(t, 0.3, { from: 700, to: 190, gain: 0.08, peak: 0.25, wet: 0.12 }); },
  add(k, t) { k.tap(t, { freq: 980, gain: 0.1, decay: 0.035, wet: 0.08 }); k.metal(E4, t, { gain: 0.028, attack: 0.006, decay: 0.3, edge: 0.8, wet: 0.18, echo: 0.1 }); },
  remove(k, t) { k.tap(t, { freq: 560, gain: 0.11, decay: 0.045, wet: 0.08 }); k.metal(A3, t, { gain: 0.018, attack: 0.005, decay: 0.14, edge: 0.7, wet: 0.12 }); },
  trash(k, t) { k.thud(t, { gain: 0.075, from: 170, to: 62, decay: 0.32, wet: 0.16 }); k.tap(t, { freq: 340, gain: 0.2, decay: 0.08, wet: 0.1 }); k.wind(t, 0.4, { from: 700, to: 190, gain: 0.14, peak: 0.25, wet: 0.2 }); },
  ok(k, t) { k.tap(t, { freq: 1100, gain: 0.07, decay: 0.03, wet: 0.08 }); k.metal(D4, t, { gain: 0.02, attack: 0.006, decay: 0.26, edge: 0.6, wet: 0.22 }); k.metal(A4, t + 0.012, { gain: 0.011, attack: 0.008, decay: 0.3, edge: 0.5, wet: 0.28 }); },
  // Do contro Re: un attrito breve e ovattato, che si nota senza allarmare.
  error(k, t) { k.metal(C4, t, { gain: 0.03, attack: 0.012, decay: 0.36, edge: 0.6, wet: 0.18 }); k.metal(D4, t, { gain: 0.025, attack: 0.012, decay: 0.36, edge: 0.6, wet: 0.18 }); },
  // L'immagine è pronta: il rintocco del logo, in piccolo.
  done(k, t) {
    k.thud(t, { gain: 0.045, from: 110, to: 73, decay: 0.5, wet: 0.3 });
    k.metal(A3, t, { gain: 0.03, attack: 0.014, decay: 1, edge: 0.9, wet: 0.4 });
    k.metal(D4, t + 0.015, { gain: 0.028, attack: 0.018, decay: 1.1, edge: 0.8, pan: -0.15, wet: 0.45, echo: 0.2 });
    k.metal(A4, t + 0.04, { gain: 0.017, attack: 0.03, decay: 1.2, edge: 0.6, pan: 0.2, wet: 0.5, echo: 0.3 });
  },
  // L'addestramento finisce dopo ore: lo stesso rintocco, con il bordone sotto.
  ready(k, t) { k.drone([D3, A3], t, { gain: 0.02, attack: 0.5, hold: 0.4, release: 1.6, cut: [160, 620] }); SOUNDS.done(k, t + 0.15); },
};

/* ---------- Riproduzione ---------- */
// I tocchi tacciono se è appena partito un suono più importante: un gesto, un suono.
const LIGHT = new Set(['pick', 'open', 'close']);
let ctx, kit, rest, last = -1e4;
let on = true;
try { on = localStorage.getItem('sound') !== 'off'; } catch { /* memoria non disponibile */ }

function wake() {
  if (!ctx) { ctx = new AudioContext({ latencyHint: 'interactive' }); kit = new Kit(ctx); }
  // Senza suoni l'audio si mette a riposo, per non consumare energia.
  clearTimeout(rest);
  rest = setTimeout(() => ctx.suspend().catch(() => {}), 20000);
  return ctx.state === 'running' ? null : ctx.resume();
}

export function play(name, { after = 0 } = {}) {
  if (!on) return;
  const now = performance.now(), due = now + after * 1000;
  if (LIGHT.has(name) && now - last < 140) return;
  last = now;
  const start = () => {
    const late = (performance.now() - due) / 1000;
    // Meglio il silenzio di un suono fuori tempo; solo il primo, lento e sfumato, può aspettare che l'audio si avvii.
    if (!on || late > (name === 'wake' ? 1.2 : 0.4)) return;
    SOUNDS[name](kit, ctx.currentTime + Math.max(0.004, -late));
  };
  try { const waking = wake(); if (waking) waking.then(start, () => {}); else start(); } catch (e) { console.error(e); }
}
export const soundOn = () => on;
export function setSound(next) {
  on = next;
  try { localStorage.setItem('sound', on ? 'on' : 'off'); } catch { /* memoria non disponibile */ }
  if (kit) kit.master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.03);
}
// L'audio a riposo si risveglia appena premi, così il suono del clic non arriva in ritardo.
addEventListener('pointerdown', () => { if (on && ctx) wake()?.catch(() => {}); }, { capture: true, passive: true });
