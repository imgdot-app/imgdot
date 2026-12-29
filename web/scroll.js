// Barra di scorrimento a pallini: sostituisce quella di sistema in ogni area che scorre.
// Una sola colonna ferma sulla griglia: a muoversi è la luce, che la attraversa e si assottiglia alle estremità.
// Più si scorre veloce, più i pallini crescono. Ognuno si accende in fretta e si spegne piano: ne nasce una breve scia.
// Compare scorrendo o avvicinandosi al bordo, poi svanisce. Si trascina, e un clic sulla traccia porta a quel punto.
import { clamp, light, smooth, still } from '/dots.js';

const REST = 900;  // attesa prima di svanire, in ms
const NEAR = 40;   // distanza dal bordo a cui si accende
const bars = new Map();
let drag = null, raf = 0, lastTarget, lastBox;

class Bar {
  constructor(el) {
    this.el = el;
    const s = getComputedStyle(el);
    this.across = el.scrollHeight - el.clientHeight <= 2 && /auto|scroll/.test(s.overflowX);
    this.main = el.id === 'view';
    this.gap = this.main ? 7 : 6;
    this.dot = this.main ? 2 : 1.6;     // raggio al centro del cursore
    this.thick = this.main ? 20 : 15;   // area sensibile; la colonna sta al centro
    this.show = 0; this.big = 0; this.until = 0; this.energy = 0; this.glow = [];
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'dotbar';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
  }

  measure() {
    const { el, across } = this, r = el.getBoundingClientRect();
    const view = across ? el.clientWidth : el.clientHeight, all = across ? el.scrollWidth : el.scrollHeight;
    // In alto, nell'app, c'è la striscia che sposta la finestra: lì la barra non sarebbe afferrabile.
    const head = across ? 0 : Math.max(el.id === 'prompt' ? 22 : 6, document.querySelector('.mac') ? 38 - r.top : 0);
    this.range = all - view;
    this.start = (across ? r.left : r.top) + head;
    this.length = view - head - (across ? 0 : 6);
    this.edge = across ? r.bottom : r.right - (el.id === 'chats' ? 3 : 0);
    this.thumb = Math.min(this.length, Math.max(this.gap * 7, Math.min(this.gap * 16, this.length * view / all)));
    this.goal = clamp((across ? el.scrollLeft : el.scrollTop) / (this.range || 1)) * (this.length - this.thumb);
    // Dentro una pagina che scorre: se l'area esce in parte dalla vista, la barra coprirebbe altro.
    const page = this.main ? null : el.closest('#view')?.getBoundingClientRect();
    if (page && (r.bottom > page.bottom + 1 || r.top < page.top - 1)) return false;
    return el.isConnected && this.range > 2 && this.length > 24 && r.width > 0;
  }

  /** Posizione del puntatore lungo la barra e distanza dal bordo; null se è fuori. */
  locate(e) {
    if (!this.measure()) return null;
    const along = (this.across ? e.clientX : e.clientY) - this.start, off = this.edge - (this.across ? e.clientY : e.clientX);
    return along < 0 || along > this.length || off < 0 ? null : { along, off };
  }

  scrollTo(pos) {
    const v = clamp(pos / (this.length - this.thumb || 1)) * this.range;
    if (this.across) this.el.scrollLeft = v; else this.el.scrollTop = v;
  }

  wake() { this.until = performance.now() + REST; raf ||= requestAnimationFrame(loop); }

  draw(now, dt) {
    if (!this.measure()) return false;
    const on = drag?.bar === this || now < this.until;
    this.show = clamp(this.show + (on ? dt / 0.14 : -dt / 0.5));
    if (!this.show && !on) return false;
    const ease = still.matches ? 1 : 1 - Math.exp(-dt * 22);
    this.pos = this.pos === undefined ? this.goal : this.pos + (this.goal - this.pos) * ease;
    this.big += ((drag?.bar === this || this.hover ? 1 : 0) - this.big) * ease;

    // Una finestra di dialogo sta sopra a tutto: la sua barra deve starci dentro.
    if (!this.canvas.isConnected) (this.el.closest('dialog') ?? document.body).append(this.canvas);
    const { ctx, canvas, across, gap, thick, length, start, edge, thumb, pos } = this;
    const w = across ? length : thick, h = across ? thick : length, dpr = Math.min(devicePixelRatio || 1, 2);
    if (w !== this.w || h !== this.h || dpr !== this.dpr) {
      Object.assign(this, { w, h, dpr });
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    }
    canvas.style.transform = across ? `translate(${start}px, ${edge - thick}px)` : `translate(${edge - thick}px, ${start}px)`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Velocità in schermate al secondo: sale pronta, si posa con calma quando ci si ferma.
    const at = across ? this.el.scrollLeft : this.el.scrollTop, view = across ? this.el.clientWidth : this.el.clientHeight;
    const speed = Math.abs(at - (this.at ?? at)) / view / (dt || 1);
    this.at = at;
    const push = still.matches ? 0 : 1 - Math.exp(-speed / 1.4);
    this.energy += (push - this.energy) * (1 - Math.exp(-dt / (push > this.energy ? 0.09 : 0.34)));

    const rows = Math.floor(length / gap), rest = (length - rows * gap) / 2, shown = smooth(this.show), mid = thick / 2;
    if (this.glow.length !== rows) this.glow = new Array(rows).fill(0);
    const grow = this.dot - 0.8 + Math.max(this.big * 0.6, this.energy * (gap / 2 - this.dot - 0.35));
    ctx.fillStyle = light.matches ? 'rgb(31,99,234)' : 'rgb(84,154,255)';
    for (let i = 0; i < rows; i++) {
      const a = rest + (i + 0.5) * gap;
      const aim = smooth((Math.min(a - pos, pos + thumb - a) + gap) / (thumb * 0.4 + gap));
      const lit = this.glow[i] += (aim - this.glow[i]) * (still.matches ? 1 : 1 - Math.exp(-dt / (aim > this.glow[i] ? 0.035 : 0.17)));
      // La traccia affiora solo quando ci si passa sopra, e svanisce verso i capi.
      const track = this.big * 0.26 * smooth(Math.min(a, length - a) / 60);
      const alpha = shown * Math.max(lit * 0.95, track);
      if (alpha < 0.01) continue;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(across ? a : mid, across ? mid : a, 0.8 + grow * lit, 0, 6.2832);
      ctx.fill();
    }
    return true;
  }
}

function loop(now) {
  const dt = Math.min(0.05, (now - (loop.last ?? now - 16)) / 1000);
  loop.last = now;
  for (const [el, bar] of bars) if (!bar.draw(now, dt)) { bar.canvas.remove(); bars.delete(el); }
  raf = bars.size ? requestAnimationFrame(loop) : 0;
  if (!raf) loop.last = undefined;
}

const barOf = (el) => bars.get(el) ?? bars.set(el, new Bar(el)).get(el);

/** L'area che scorre sotto il puntatore, se ce n'è una. */
function boxAt(target) {
  if (target === lastTarget && lastBox?.isConnected) return lastBox;
  lastTarget = target; lastBox = null;
  for (let n = target; n instanceof Element && n !== document.body; n = n.parentElement) {
    if (n.scrollHeight - n.clientHeight <= 2 && n.scrollWidth - n.clientWidth <= 2) continue;
    const s = getComputedStyle(n);
    if ((n.scrollHeight - n.clientHeight > 2 && /auto|scroll/.test(s.overflowY)) || (n.scrollWidth - n.clientWidth > 2 && /auto|scroll/.test(s.overflowX))) return (lastBox = n);
  }
  return null;
}

document.addEventListener('scroll', (e) => {
  const el = e.target;
  if (!(el instanceof Element) || !(el.scrollHeight - el.clientHeight > 2 || el.scrollWidth - el.clientWidth > 2)) return;
  if (/auto|scroll/.test(getComputedStyle(el).overflow)) barOf(el).wake();
}, { capture: true, passive: true });

document.addEventListener('pointermove', (e) => {
  if (drag) { drag.bar.measure(); drag.bar.scrollTo((drag.bar.across ? e.clientX : e.clientY) - drag.bar.start - drag.grip); drag.bar.wake(); return; }
  for (const b of bars.values()) b.hover = false;
  if (e.buttons || e.target.id === 'resize') return;
  const el = boxAt(e.target);
  if (!el) return;
  const bar = bars.get(el), known = bar ?? new Bar(el), at = known.locate(e);
  if (!at || at.off > NEAR) return;
  bars.set(el, known);
  known.hover = at.off <= known.thick;
  known.wake();
}, { capture: true, passive: true });

document.addEventListener('pointerdown', (e) => {
  if (e.button || e.target.id === 'resize') return;
  const bar = bars.get(boxAt(e.target)), at = bar?.show > 0.2 ? bar.locate(e) : null;
  if (!at || at.off > bar.thick) return;
  e.preventDefault(); e.stopPropagation();
  const inside = at.along >= bar.goal && at.along <= bar.goal + bar.thumb;
  drag = { bar, grip: inside ? at.along - bar.goal : bar.thumb / 2 };
  if (!inside) bar.scrollTo(at.along - drag.grip);
  document.body.classList.add('scrubbing');
  bar.wake();
}, { capture: true });
// La pressione sulla barra non deve selezionare testo né attivare ciò che c'è sotto.
document.addEventListener('mousedown', (e) => { if (drag) { e.preventDefault(); e.stopPropagation(); } }, { capture: true });
let muted = 0;
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => {
  if (!drag) return;
  drag.bar.wake(); drag = null; muted = performance.now();
  document.body.classList.remove('scrubbing');
}, { capture: true });
document.addEventListener('click', (e) => { if (performance.now() - muted < 60) { e.preventDefault(); e.stopPropagation(); } muted = 0; }, { capture: true });
