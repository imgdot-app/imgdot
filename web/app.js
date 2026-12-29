import { DotField } from '/dots.js';
import { SCENES } from '/scenes.js';
import { openSplash } from '/splash.js';
import '/scroll.js';
import { play, setSound, soundOn } from '/sound.js';
import { LANGUAGES, language, setLanguage, t, translatePage } from '/i18n.js';
import { $, api, ask, errorText, gb, guard, h, hours, icon, secs, toast } from '/ui.js';
import { failure, fitLine, installBar, lacking, modelsPage, progress } from '/models.js';
import { Setup } from '/onboarding.js';

const copy = guard(async (text, done) => {
  try { await navigator.clipboard.writeText(text); } catch {
    // Non tutte le WebView espongono gli Appunti moderni su 127.0.0.1.
    const area = h('textarea', { readonly: true }); area.value = text;
    document.body.append(area); area.select();
    const ok = document.execCommand('copy'); area.remove();
    if (!ok) throw new Error(t('copy.fail'));
  }
  play('ok');
  toast(done);
});
/* ---------- Stato ---------- */
const RATIOS = ['1:1', '4:5', '2:3', '9:16', '5:4', '3:2', '16:9'];
/** Scelte del campo di testo. Testi e misure dipendono dalla lingua e dal modello, quindi si calcolano ogni volta. */
const OPTIONS = {
  ratio: () => RATIOS.map((v) => ({ v, label: v, hint: t(`ratio.${v}`) })),
  quality: () => ['fast', 'standard', 'high'].map((v) => ({ v, label: t(`quality.${v}`), hint: t(`quality.${v}.hint`, { px: (modelInUse() ?? status?.models[0])?.sizes[v] ?? '' }) })),
  count: () => [1, 2, 3, 4].map((v) => ({ v, label: t('images', { n: v }) })),
};
const saved = JSON.parse(localStorage.getItem('options') ?? '{}');
const options = { ratio: '1:1', quality: 'fast', count: 1 };
for (const [k, all] of [['ratio', RATIOS], ['quality', ['fast', 'standard', 'high']], ['count', [1, 2, 3, 4]]]) if (all.includes(saved[k])) options[k] = saved[k];
options.liveGen = saved.liveGen === true; // mostra il lavoro del modello al posto della trama

let status = null, chats = [], chat = null, page = null, refs = [];
let training = null; // addestramento aperto, o quello della conversazione aperta
const modelOf = (id) => status?.models.find((m) => m.id === id);
/** Modello con cui si sta per creare: con un addestramento aperto è il suo, altrimenti quello scelto. */
const modelInUse = () => modelOf(training?.model ?? status?.model);
const live = new Map();   // messageId → ultimo avanzamento
const fields = new Map(); // `${messageId}:${i}` → DotField

/* ---------- Menu laterale ---------- */
// Largo quanto si vuole, oppure ridotto alle sole icone. Nelle finestre strette si apre sopra la pagina.
const SIDE = { min: 248, max: 420, snap: 148, base: 264 };
const side = { w: SIDE.base, rail: false, ...JSON.parse(localStorage.getItem('side') ?? '{}') };
side.w = Math.max(SIDE.min, side.w);
const narrow = matchMedia('(max-width: 760px)');
let sideOver = false; // aperto sopra la pagina, solo nelle finestre strette
const isRail = () => page !== 'setup' && (narrow.matches ? !sideOver : side.rail);
function applySide() {
  const rail = isRail(), toggle = $('#toggle'), label = t(rail ? 'menu.open' : 'menu.fold');
  $('#sidebar').style.setProperty('--side-w', `${side.w}px`);
  document.body.classList.toggle('rail', rail);
  toggle.title = label; toggle.setAttribute('aria-label', label); toggle.setAttribute('aria-expanded', String(!rail));
  // Da ridotto i nomi non si leggono: li mostra il suggerimento.
  document.querySelectorAll('.side-nav button').forEach((b) => { b.title = rail ? b.textContent.trim() : ''; });
  const r = $('#resize');
  r.setAttribute('aria-valuemin', SIDE.min); r.setAttribute('aria-valuemax', SIDE.max); r.setAttribute('aria-valuenow', rail ? 0 : side.w);
}
function setSide(next) { Object.assign(side, next); localStorage.setItem('side', JSON.stringify(side)); applySide(); }
const sideSound = () => play(isRail() ? 'fold' : 'unfold');
function toggleSide() { if (narrow.matches) { sideOver = !sideOver; applySide(); } else setSide({ rail: !side.rail }); sideSound(); }
const closeOver = () => { if (sideOver) { sideOver = false; applySide(); } };
narrow.addEventListener('change', () => { sideOver = false; applySide(); });
$('#toggle').onclick = toggleSide;
$('#main').addEventListener('pointerdown', closeOver);
const sideTo = (x) => setSide(x < SIDE.snap ? { rail: true } : { rail: false, w: Math.round(Math.min(SIDE.max, Math.max(SIDE.min, x))) });
$('#resize').addEventListener('pointerdown', (e) => {
  if (e.button) return;
  e.preventDefault();
  const r = e.currentTarget, from = e.clientX, grip = r.parentElement.getBoundingClientRect().right - from;
  const bar = r.parentElement, body = document.body.classList;
  let x = null, frame = 0, settle;
  r.setPointerCapture(e.pointerId);
  // Il bordo resta attaccato al puntatore: una sola misura per fotogramma, senza animazioni né salvataggi.
  // Solo il passaggio da e verso le icone è animato.
  const follow = () => {
    frame = 0;
    const rail = x < SIDE.snap;
    if (!rail) bar.style.setProperty('--side-w', `${side.w = Math.min(SIDE.max, Math.max(SIDE.min, x))}px`);
    if (rail === side.rail) return;
    side.rail = rail;
    body.add('snapping');
    clearTimeout(settle);
    settle = setTimeout(() => body.remove('snapping'), 240);
    applySide();
    sideSound();
  };
  const move = (ev) => {
    if (x === null && Math.abs(ev.clientX - from) < 3) return;
    if (x === null) body.add('resizing');
    x = ev.clientX + grip;
    frame ||= requestAnimationFrame(follow);
  };
  const end = () => {
    if (frame) { cancelAnimationFrame(frame); follow(); }
    if (x !== null) setSide({ w: Math.round(side.w) });
    body.remove('resizing'); r.removeEventListener('pointermove', move); r.removeEventListener('lostpointercapture', end); };
  r.addEventListener('pointermove', move);
  r.addEventListener('lostpointercapture', end);
});
$('#resize').addEventListener('dblclick', toggleSide);
$('#resize').addEventListener('keydown', (e) => {
  const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
  if (e.key === 'Enter') toggleSide();
  if (!d) return;
  e.preventDefault();
  const was = side.rail;
  if (side.rail) { if (d > 0) setSide({ rail: false }); } else sideTo(side.w === SIDE.min && d < 0 ? 0 : side.w + d);
  if (was !== side.rail) sideSound();
});
applySide();

/* ---------- Navigazione ---------- */
const ambient = new DotField($('#ambient'), {
  gap: 13, ambient: true, scenes: SCENES,
  // La scena occupa lo spazio sopra il titolo, ma è più larga: ai lati sfuma nella trama della pagina.
  measure() {
    if (page === 'setup') return setupPlaces();
    const o = $('#ambient').getBoundingClientRect(), m = $('#motion').getBoundingClientRect(), hero = $('#hero').getBoundingClientRect(), a = $('#main').getBoundingClientRect(), c = $('#composer').getBoundingClientRect();
    const h = m.height * 1.3, w = Math.min($('#main').clientWidth * 1.1, h * 2.5), cx = hero.left + hero.width / 2 - o.left;
    return {
      stage: m.height ? { x: cx - w / 2, y: m.top - o.top + m.height * 0.44 - h / 2, w, h } : null,
      area: { x: a.left - o.left, y: a.top - o.top, w: a.width, h: a.height },
      quiet: [
        ...quietAround([$('#hero')], 200, o),
        { x: c.left - o.left, y: c.top - o.top, w: c.width, h: c.height, reach: 150 },
        ...quietAround(document.querySelectorAll('#ideas button'), 110, o),
      ],
    };
  },
});
/** Lo spazio davvero occupato dalle parole di un elemento, non dal suo riquadro: la trama si attenua lì attorno, in ogni lingua. */
const words = document.createRange();
function quietAround(els, reach, from = { left: 0, top: 0 }) {
  return [...els].flatMap((el) => {
    words.selectNodeContents(el);
    const text = words.getBoundingClientRect(), own = el.getBoundingClientRect(), r = el.matches('h1, h2, p') && text.width ? text : own;
    return r.width ? [{ x: r.left - from.left, y: r.top - from.top, w: r.width, h: r.height, reach }] : [];
  });
}
/** Durante la configurazione la scena sta sopra il testo e la trama si attenua dietro a ciò che si legge. */
function setupPlaces() {
  const area = { x: 0, y: 0, w: innerWidth, h: innerHeight }, body = $('.setup-body')?.getBoundingClientRect(), s = $('.setup-stage')?.getBoundingClientRect();
  if (!body) return { stage: null, quiet: [], area };
  const height = s.height * 1.3, w = Math.min(innerWidth * 1.05, height * 3);
  return { area, stage: s.height > 40 ? { x: s.left + s.width / 2 - w / 2, y: s.top + s.height * 0.46 - height / 2, w, h: height, clear: 0.85 } : null, quiet: [...quietAround(document.querySelectorAll('.setup-body h1, .setup-body p, .setup-body label, .setup-body .row > *, .setup-body .path'), 135), ...quietAround(document.querySelectorAll('.logo, #sound'), 90)] };
}
const setup = new Setup({ field: ambient, view: $('#view'), status: () => status, leave: () => { ambient.compose(SCENES); goHome(); } });
// Il cursore muove tutte le trame visibili: home, generazioni in corso, installazione.
openSplash(ambient);
const textures = () => [ambient, studyField, ...fields.values()].filter((f) => f && !f.paused);
addEventListener('pointermove', (e) => textures().forEach((f) => f.point(e)));
document.documentElement.addEventListener('pointerleave', () => textures().forEach((f) => f.point(null)));

function show(next) {
  page = next;
  ambient.paused = next !== 'home' && next !== 'setup';
  for (const f of fields.values()) f.destroy();
  fields.clear();
  studyField?.destroy(); studyField = null;
  document.body.classList.remove('home', 'thread-page', 'gallery', 'setup', 'training', 'trained', 'models');
  document.body.classList.add(next === 'thread' ? 'thread-page' : next);
  $('#view').replaceChildren();
  $('#view').scrollTop = 0;
  if (next !== 'thread' && next !== 'training' && next !== 'trained') training = null;
  $('#nav-gallery').classList.toggle('on', next === 'gallery');
  $('#nav-models').classList.toggle('on', next === 'models');
  $('#nav-training').classList.toggle('on', next === 'training' || !!training);
  $('#drop p').textContent = t(next === 'training' ? 'drop.training' : 'drop.ref');
  sideOver = false; applySide();
  renderChats();
  renderPickers();
  syncSend();
}
function goHome() { chat = null; show('home'); $('#prompt').focus(); }
function showSetup() { chat = null; show('setup'); setup.open(); }
function showModels() { chat = null; show('models'); $('#view').append(modelsPage(status)); }
const openChat = guard(async (id) => {
  chat = await api('GET', `/api/chats/${id}`);
  training = chat.trainingId ? await api('GET', `/api/trainings/${chat.trainingId}`).catch(() => null) : null;
  openThread(chat.messages);
  toBottom();
  if (status?.ready) $('#prompt').focus();
});
function openThread(messages) {
  show('thread');
  const tr = training;
  $('#view').append(h('div', { class: 'thread' },
    chat.trainingId ? h('button', { class: 'from', disabled: !tr, onclick: () => openTraining(tr.id) }, icon('layers'), tr ? tr.name : t('training.deleted')) : null,
    messages.map(renderMessage)));
}
const toBottom = (smooth) => $('#view').scrollTo({ top: $('#view').scrollHeight, behavior: smooth ? 'smooth' : 'instant' });

/* ---------- Barra laterale ---------- */
const refreshChats = async () => { chats = await api('GET', '/api/chats'); renderChats(); };
function renderChats() {
  const day = (at) => Math.floor((new Date().setHours(24, 0, 0, 0) - at) / 864e5);
  const out = [];
  let group;
  for (const c of chats) {
    const d = day(c.updated);
    const g = t(d <= 0 ? 'day.today' : d === 1 ? 'day.yesterday' : d < 7 ? 'day.week' : 'day.before');
    if (g !== group) out.push(h('h2', {}, group = g));
    out.push(h('div', { class: `chat${page === 'thread' && chat?.id === c.id ? ' on' : ''}` },
      h('button', { title: c.title, onclick: () => openChat(c.id) }, c.trainingId ? icon('layers') : null, c.title),
      h('button', { class: 'icon', 'aria-label': t('chat.delete', { title: c.title }), onclick: () => removeChat(c) }, icon('trash'))));
  }
  $('#chats').replaceChildren(...out);
}
const removeChat = guard(async (c) => {
  if (!await ask(t('chat.deleteTitle'), t('chat.deleteText', { title: c.title }), t('delete'))) return;
  await api('DELETE', `/api/chats/${c.id}`);
  if (chat?.id === c.id) goHome(); else if (page === 'gallery') showGallery();
  await refreshChats();
});
/* ---------- Messaggi ---------- */
const STAGES = {
  queued: 'queued', waiting: 'queued', starting: 'prepare', loading: 'prepare', preparing: 'prepare', conditioning: 'read', vae_encode: 'look', tiling: 'look',
};
const running = (m) => m.status === 'queued' || m.status === 'running';

function renderMessage(m) {
  if (m.role === 'user') {
    return h('div', { class: 'user' }, m.refs.length ? h('div', {}, m.refs.map((r) => h('img', { src: `/images/${r}`, alt: t('image.ref') }))) : null, h('p', {}, m.text));
  }
  const el = h('div', { class: 'answer', id: `m-${m.id}` });
  fillAnswer(el, m);
  return el;
}

function tile(m, i) {
  const { width, height } = m.params;
  return h('div', { class: 'tile', vars: { '--r': width / height } });
}

/** LiveGen: non tocca l'immagine, cambia solo cosa si vede mentre si crea. Vale subito e resta scelta per le prossime. */
function drawLiveGen(b) {
  b.classList.toggle('on', options.liveGen);
  b.setAttribute('aria-pressed', String(options.liveGen));
  b.title = t(options.liveGen ? 'livegen.off' : 'livegen.on');
}
function liveGenToggle() {
  const b = h('button', { type: 'button', class: 'livegen', onclick: () => {
    options.liveGen = !options.liveGen;
    localStorage.setItem('options', JSON.stringify(options));
    play('pick');
    document.querySelectorAll('.livegen').forEach(drawLiveGen);
    for (const f of fields.values()) f.liveGen = options.liveGen;
    for (const x of chat?.messages ?? []) if (x.role === 'assistant' && running(x)) updateLive(x);
  } }, icon('livegen'), 'LiveGen');
  drawLiveGen(b);
  return b;
}

function fillAnswer(el, m) {
  if (running(m)) {
    const tiles = Array.from({ length: m.params.count }, (_, i) => {
      const box = tile(m, i), c = h('canvas', { 'aria-hidden': 'true' });
      box.classList.add('weaving');
      box.append(c);
      requestAnimationFrame(() => { if (c.isConnected && !fields.has(`${m.id}:${i}`)) { fields.set(`${m.id}:${i}`, new DotField(c, m.params.count > 1 ? { gap: 10, bleed: 5, radius: 18 } : { gap: 12, bleed: 34, radius: 22 })); updateLive(m); } });
      return box;
    });
    el.replaceChildren(h('div', { class: `tiles${tiles.length > 1 ? ' many' : ''}` }, tiles), h('div', { class: 'live', vars: { '--r': tiles.length > 1 ? 9 : m.params.width / m.params.height } }, h('b', { role: 'status' }), h('span'), liveGenToggle()));
    updateLive(m);
    return;
  }
  if (m.status !== 'done') {
    el.replaceChildren(h('div', { class: `note${m.status === 'error' ? ' bad' : ''}` },
      h('p', {}, m.status === 'error' ? errorText(m.error) : t('stopped')),
      h('button', { class: 'btn', onclick: () => again(m) }, icon('redo'), t('retry'))));
    return;
  }
  el.replaceChildren(h('div', { class: `tiles${m.images.length > 1 ? ' many' : ''}` }, m.images.map((im, i) => doneTile(m, im, i))), meta(m));
}

function doneTile(m, im, i) {
  const box = tile(m, i);
  box.append(picture(m, im), actions(m, im));
  return box;
}
const itemOf = (m, im) => ({ ...im, prompt: m.prompt, model: m.params.model });
const picture = (m, im) => h('img', { src: `/images/${im.id}`, alt: m.prompt, tabindex: 0, role: 'button',
  onclick: () => openLightbox(threadItems(), im.id), onkeydown: (e) => { if (e.key === 'Enter') openLightbox(threadItems(), im.id); } });
const actions = (m, im) => h('div', { class: 'acts' },
  h('button', { title: t('image.useRef'), onclick: () => addRef(im.id, im.width / im.height) }, icon('ref'), t('reference')),
  h('button', { class: 'round', 'aria-label': t('download'), title: t('download'), onclick: () => download(itemOf(m, im)) }, icon('down')));
const meta = (m) => h('div', { class: 'meta' },
  h('button', { class: 'icon', 'aria-label': t('again'), title: t('again'), onclick: () => again(m) }, icon('redo')),
  h('button', { class: 'icon', 'aria-label': t('copy.prompt'), title: t('copy.prompt'), onclick: () => copy(m.prompt, t('copy.done')) }, icon('copy')),
  h('span', {}, [status.models.length && modelOf(m.params.model ?? 'flux2-klein-4b')?.name, `${m.params.width} × ${m.params.height}`, secs(m.elapsed)].filter(Boolean).join(' · ')));
const threadItems = () => chat.messages.flatMap((m) => (m.images ?? []).map((im) => itemOf(m, im)));

/** La trama non sparisce: si mescola fino a diventare l'immagine. */
async function revealAnswer(el, m) {
  const tiles = [...el.querySelectorAll('.tile')];
  const ready = await Promise.all(m.images.map(async (im) => { const p = picture(m, im); try { await p.decode(); } catch { /* si mostra comunque */ } return p; }));
  if (!el.isConnected) return;
  tiles.forEach((box, i) => {
    const key = `${m.id}:${i}`, field = fields.get(key), pic = ready[i];
    box.append(pic, actions(m, m.images[i]));
    if (!field) { box.classList.remove('weaving'); return; }
    box.classList.add('revealing');
    setTimeout(() => field.reveal(pic, () => { box.classList.remove('revealing', 'weaving'); field.canvas.remove(); fields.delete(key); }), i * 220);
  });
  el.querySelector('.live')?.replaceWith(meta(m));
}

const paceKey = (m) => `pace:${m.params.model}:${m.params.quality}:${m.refs.length ? 'edit' : 'new'}${m.params.liveGen ? ':liveGen' : ''}`;
function updateLive(m) {
  const el = document.getElementById(`m-${m.id}`);
  if (!el) return;
  const l = live.get(m.id) ?? { stage: m.status === 'queued' ? 'queued' : 'starting' };
  const { count } = m.params, total = l.total ?? m.params.steps ?? 4;
  // La decodifica a riquadri serve sia a leggere i riferimenti, prima di iniziare, sia a rifinire, alla fine.
  const steps = l.steps ?? {}, last = steps[l.pass] ?? 0;
  const finishing = l.stage === 'vae_decode' || l.stage === 'encoding' || ((steps[count] ?? 0) >= total && l.stage !== 'sampling');
  const composing = !finishing && (l.stage === 'sampling' || last > 0);
  const name = t(finishing ? 'stage.finish' : composing ? (count > 1 ? 'stage.composeMany' : 'stage.compose') : `stage.${STAGES[l.stage] ?? 'work'}`, { i: Math.min(l.pass, count), n: count });
  const label = composing && options.liveGen && last ? `${name}, ${t('stage.step', { i: last, n: total })}` : name;
  const [b, span] = el.querySelector('.live')?.children ?? [];
  if (!b) return;
  if (b.textContent !== label) b.textContent = label;
  const pace = Number(localStorage.getItem(paceKey(m)));
  const left = pace && l.elapsed ? pace * count - l.elapsed : 0;
  span.textContent = !l.elapsed ? '' : left > 3000 ? t('time.left', { time: secs(left) }) : secs(l.elapsed);
  for (let i = 0; i < count; i++) {
    const f = fields.get(`${m.id}:${i}`);
    if (!f) continue;
    const step = steps[i + 1] ?? 0;
    f.liveGen = options.liveGen;
    const now = (l.pass ?? 0) > i + 1 || finishing ? 1 : l.pass === i + 1 && composing ? 0.15 + 0.7 * (step / total) : 0;
    f.progress = Math.max(f.progress, now);
    if (step && f.seen !== step) { f.seen = step; f.preview(`/previews/${m.id}/${i + 1}/${step}`); }
  }
}

function onMessage({ chatId, message: m, live: l }) {
  // Si sente anche da un'altra pagina: spesso si aspetta facendo altro. L'interruzione ha già suonato al clic.
  if (live.has(m.id) && (m.status === 'done' || m.status === 'error')) play(m.status);
  if (running(m)) live.set(m.id, l.stage ? l : live.get(m.id) ?? l); else live.delete(m.id);
  if (m.status === 'done') localStorage.setItem(paceKey(m), m.elapsed / m.params.count);
  if (chat?.id !== chatId) return;
  const at = chat.messages.findIndex((x) => x.id === m.id);
  if (at < 0) return;
  const was = chat.messages[at];
  chat.messages[at] = m;
  const el = document.getElementById(`m-${m.id}`);
  if (el) {
    if (running(m)) updateLive(m);
    else if (running(was)) {
      if (m.status === 'done') revealAnswer(el, m);
      else { dropFields(m.id); fillAnswer(el, m); }
    }
  }
  syncSend();
}
function dropFields(id) {
  for (const [k, f] of fields) if (k.startsWith(id)) { f.destroy(); fields.delete(k); }
}

/* ---------- Composer ---------- */
const prompt = $('#prompt');
const active = () => (page === 'thread' ? chat?.messages.findLast((m) => m.role === 'assistant' && running(m)) : null);
function syncSend() {
  const model = modelInUse(), typed = prompt.value.trim(), stop = active() && !typed;
  const b = $('#send');
  b.disabled = !stop && (!typed || !model?.installed);
  b.classList.toggle('working', sending || !!active());
  b.setAttribute('aria-label', t(stop ? 'stop' : 'create'));
  b.replaceChildren(icon(stop ? 'stop' : 'up'));
  prompt.placeholder = status && !model ? t('prompt.none') : refs.length ? t('prompt.edit') : page === 'thread' ? t('prompt.next') : page === 'trained' ? t('prompt.trained', { name: training.name }) : t('prompt.first');
  const attach = $('#attach'), can = !model || model.refs > 0;
  attach.disabled = !can;
  attach.title = can ? t('attach') : t('attach.no', { model: model.name });
  attach.setAttribute('aria-label', attach.title);
}
function grow() { prompt.style.height = 'auto'; prompt.style.height = `${Math.min(210, prompt.scrollHeight)}px`; syncSend(); }
prompt.addEventListener('input', grow);
let typing;
prompt.addEventListener('input', () => {
  $('#composer').classList.add('typing');
  clearTimeout(typing);
  typing = setTimeout(() => $('#composer').classList.remove('typing'), 700);
});
prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (prompt.value.trim() && !$('#send').disabled) $('#composer').requestSubmit(); }
});
let sending = false;
const generate = guard(async (body) => {
  if (sending) return false;
  sending = true;
  play('send');
  syncSend();
  try {
    const { chat: updated } = await api('POST', '/api/generate', { ...body, chatId: page === 'thread' ? chat?.id : null, trainingId: page === 'trained' ? training?.id : null });
    const fresh = page !== 'thread';
    chat = updated;
    if (fresh) openThread([]);
    $('.thread').append(...chat.messages.slice(-2).map(renderMessage));
    toBottom(!fresh);
    syncSend();
    refreshChats();
    return true;
  } finally { sending = false; syncSend(); }
});
$('#composer').addEventListener('submit', guard(async (e) => {
  e.preventDefault();
  const text = prompt.value.trim();
  if (!text) { const m = active(); if (m) play('stop'); if (m) await api('POST', `/api/messages/${m.id}/cancel`); return; }
  if (await generate({ ...options, prompt: text, refs: refs.map((r) => r.id) })) { prompt.value = ''; refs = []; renderRefs(); grow(); }
}));
// Una variante nasce dallo stesso modello, se c'è ancora.
const again = (m) => generate({ model: modelOf(m.params.model)?.installed ? m.params.model : undefined, prompt: m.prompt, refs: m.refs, ratio: m.params.ratio, quality: m.params.quality, count: m.params.count, liveGen: options.liveGen });

function renderRefs() {
  $('#refs').replaceChildren(...refs.map((r) => h('div', { class: 'ref' }, h('img', { src: `/images/${r.id}`, alt: t('reference') }),
    h('button', { type: 'button', 'aria-label': t('ref.remove'), onclick: () => { play('remove'); refs = refs.filter((x) => x !== r); renderRefs(); } }, icon('x')))));
  syncSend();
}
function addRef(id, ratio) {
  const model = modelInUse(), max = model?.refs ?? 0;
  if (refs.length >= max) return play('error'), toast(t(max ? 'error.maxRefs' : 'error.noRefs', { max, model: model?.name ?? '' }));
  if (!refs.some((r) => r.id === id)) refs.push({ id });
  play('add');
  // Il risultato mantiene le proporzioni dell'immagine di partenza.
  const value = (v) => { const [a, b] = v.split(':'); return Math.abs(Math.log(a / b / ratio)); };
  if (refs.length === 1) setOption('ratio', [...RATIOS].sort((a, b) => value(a) - value(b))[0]);
  if (page === 'gallery') goHome();
  renderRefs();
  prompt.focus();
}
/** Riduce l'immagine e la converte in PNG. `opaque` riempie le trasparenze di bianco. */
async function shrink(f, opaque) {
  let bmp;
  try { bmp = await createImageBitmap(f); } catch { play('error'); toast(t('image.unreadable')); return null; }
  // Oltre 1024 px il modello non guadagna dettagli, ma la memoria sì che ne risente.
  const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }), x = c.getContext('2d');
  if (opaque) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return { ratio: bmp.width / bmp.height, blob: await new Promise((r) => c.toBlob(r, 'image/png')) };
}
const upload = guard(async (files) => {
  if (!status?.ready) return;
  for (const f of [...files].filter((x) => x.type.startsWith('image/'))) {
    const small = await shrink(f);
    if (!small) continue;
    const { id } = await api('POST', '/api/uploads', small.blob);
    addRef(id, small.ratio);
  }
});
$('#attach').onclick = () => $('#file').click();
$('#file').onchange = (e) => { upload([...e.target.files]); e.target.value = ''; };
prompt.addEventListener('paste', (e) => { if (e.clipboardData.files.length) { e.preventDefault(); upload([...e.clipboardData.files]); } });
let dragDepth = 0;
// Un'immagine dell'app trascinata, anche per sbaglio, non diventa un riferimento: per quello c'è il suo tasto.
// Si può comunque portarla fuori, per esempio sulla Scrivania.
let ownDrag = false;
addEventListener('dragstart', () => { ownDrag = true; });
for (const type of ['dragend', 'pointermove', 'pointerdown']) addEventListener(type, () => { ownDrag = false; });
const dropTarget = () => (['home', 'thread', 'trained'].includes(page) ? upload : page === 'training' && training?.status === 'draft' ? addImages : null);
const hasFiles = (e) => !ownDrag && e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e) && dropTarget()) { dragDepth++; document.body.classList.add('dragging'); } });
addEventListener('dragleave', () => { if (dragDepth && !--dragDepth) document.body.classList.remove('dragging'); });
addEventListener('dragover', (e) => { e.preventDefault(); if (ownDrag) e.dataTransfer.dropEffect = 'none'; });
addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging'); if (hasFiles(e)) dropTarget()?.([...e.dataTransfer.files]); ownDrag = false; });

function shape(v) {
  const [a, b] = v.split(':').map(Number), k = 15 / Math.max(a, b), i = h('i');
  i.style.width = `${a * k}px`; i.style.height = `${b * k}px`;
  return h('span', { class: 'shape' }, i);
}
function setOption(key, v) {
  if (key === 'model') return guard(() => api('PATCH', '/api/settings', { model: v }))();
  options[key] = v; localStorage.setItem('options', JSON.stringify(options)); renderPicker(key);
}
const renderPickers = () => ['model', ...Object.keys(OPTIONS)].forEach(renderPicker);
function renderPicker(key) {
  const box = $(`#pick-${key}`), model = modelInUse();
  if (box.querySelector('.menu')) return; // aperto: non si chiude sotto le dita
  // Un addestramento funziona solo con il suo modello: lì il nome si legge ma non si cambia.
  const fixed = key === 'model' && !!training, now = key === 'model' ? { label: model?.name ?? t('engine.none') } : OPTIONS[key]().find((o) => o.v === options[key]);
  const chip = h('button', { type: 'button', class: 'chip', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `${t(`pick.${key}`)}: ${now.label}`, disabled: fixed,
    onclick: (e) => {
      e.stopPropagation();
      if (key === 'model' && !status?.ready) return showModels();
      const open = box.querySelector('.menu'); closeMenus(); if (!open) openMenu(box, chip, t(`pick.${key}`), entries(key));
    } }, key === 'ratio' ? shape(now.v) : null, h('span', {}, key === 'count' ? `×${now.v}` : now.label));
  box.replaceChildren(chip);
}
function entries(key) {
  if (key !== 'model') return OPTIONS[key]().map((o) => ({ ...o, on: o.v === options[key], icon: key === 'ratio' ? shape(o.v) : null, pick: () => setOption(key, o.v) }));
  return [...status.models.filter((m) => m.installed).map((m) => ({ label: m.name, hint: m.english ? t('tag.english') : m.refs ? t('tag.refs') : '', on: m.id === status.model, pick: () => setOption('model', m.id) })),
    { label: t('pick.manage'), icon: icon('cube'), pick: showModels, plain: true }];
}
/** Menu a comparsa: ogni voce ha etichetta, eventuale spiegazione e cosa fare quando si sceglie. */
function openMenu(box, chip, label, items) {
  chip.setAttribute('aria-expanded', 'true');
  const menu = h('div', { class: 'menu', role: 'menu', 'aria-label': label }, items.map((o) =>
    h('button', { type: 'button', role: o.plain ? 'menuitem' : 'menuitemradio', class: o.plain ? 'apart' : null, 'aria-checked': o.plain ? null : String(o.on), onclick: () => { closeMenus(); o.pick(); box.querySelector('button')?.focus(); } },
      o.icon, h('span', {}, o.label, o.hint ? h('small', {}, o.hint) : null), o.on ? icon('check') : null)));
  menu.addEventListener('click', (e) => e.stopPropagation());
  menu.addEventListener('keydown', (e) => {
    const all = [...menu.children], i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all.at((i + (e.key === 'ArrowDown' ? 1 : -1)) % all.length).focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); closeMenus(); chip.focus(); }
  });
  box.append(menu);
  (menu.querySelector('[aria-checked=true]') ?? menu.firstChild).focus();
}
function closeMenus() { document.querySelectorAll('.menu').forEach((m) => { m.previousSibling.setAttribute('aria-expanded', 'false'); m.remove(); }); }
addEventListener('click', closeMenus);

/* ---------- Immagini ---------- */
function download({ id, prompt: p, seed }) {
  const name = p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-|-$/g, '') || t('fileName');
  const a = h('a', { href: `/images/${id}`, download: `${name}-${seed}.png` });
  document.body.append(a); a.click(); a.remove();
  play('ok');
}
function openLightbox(items, id) {
  const d = $('#lightbox');
  let i = items.findIndex((x) => x.id === id);
  const go = (n) => { if (items[i + n]) { i += n; draw(); } };
  const draw = () => {
    const it = items[i];
    d.replaceChildren(
      h('div', { class: 'pic', onclick: (e) => { if (e.target === e.currentTarget) d.close(); } }, h('img', { src: `/images/${it.id}`, alt: it.prompt }),
        items[i - 1] && h('button', { class: 'icon nav prev', 'aria-label': t('view.prev'), onclick: () => go(-1) }, icon('prev')),
        items[i + 1] && h('button', { class: 'icon nav next', 'aria-label': t('view.next'), onclick: () => go(1) }, icon('next'))),
      h('aside', {}, h('button', { class: 'icon close', 'aria-label': t('close'), onclick: () => d.close() }, icon('x')),
        h('p', { class: 'words' }, it.prompt),
        h('dl', {}, h('dt', {}, t('view.size')), h('dd', {}, `${it.width} × ${it.height}`), h('dt', {}, 'Seed'), h('dd', {}, String(it.seed)), modelOf(it.model ?? 'flux2-klein-4b') ? [h('dt', {}, t('view.model')), h('dd', {}, modelOf(it.model ?? 'flux2-klein-4b').name)] : null),
        h('div', { class: 'go' },
          h('button', { class: 'btn main', onclick: () => { d.close(); addRef(it.id, it.width / it.height); } }, icon('ref'), t('view.useRef')),
          h('button', { class: 'btn', onclick: () => download(it) }, icon('down'), t('download')),
          it.chatId && it.chatId !== chat?.id ? h('button', { class: 'btn', onclick: () => { d.close(); openChat(it.chatId); } }, t('view.chat')) : null)));
  };
  d.onkeydown = (e) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
  draw();
  d.addEventListener('close', () => play('close'), { once: true });
  play('open');
  d.showModal();
}
const masonry = (items) => h('div', { class: 'masonry' }, items.map((it) => h('button', { 'aria-label': it.prompt, vars: { '--r': it.width / it.height }, onclick: () => openLightbox(items, it.id) }, h('img', { src: `/images/${it.id}`, alt: '', loading: 'lazy' }))));
const showGallery = guard(async () => {
  const items = await api('GET', '/api/gallery');
  chat = null;
  show('gallery');
  $('#view').append(h('div', { class: 'wall' }, h('h1', {}, t('nav.gallery')), items.length
    ? masonry(items)
    : h('p', { class: 'empty' }, t('gallery.empty'))));
});

/* ---------- Training ---------- */
const MIN_IMAGES = 4;
const LENGTHS = [[300, 'fast'], [500, 'balanced'], [1000, 'deep']];
const percent = (x) => (x.total ? Math.floor((x.step / x.total) * 100) : 0);
const plural = (n) => t('images', { n });
const paceOf = (x) => x.pace ?? modelOf(x.model)?.training?.pace ?? 30;
const trainable = () => status.models.filter((m) => m.installed && m.training);
const stateOf = (x) => ({
  draft: () => (x.images.length ? t('training.toStart', { images: plural(x.images.length) }) : t('training.toPrepare')),
  running: () => (x.stopping ? t('training.saving') : t('training.running', { p: percent(x) })),
  paused: () => t('training.pausedAt', { p: percent(x) }),
  done: () => t('training.ready'),
}[x.status]());
const pageHead = (...kids) => h('div', { class: 'head' }, kids);

const showTraining = guard(async () => {
  const items = await api('GET', '/api/trainings');
  chat = training = null;
  show('training');
  const add = h('button', { class: 'btn main', onclick: newTraining, disabled: !trainable().length }, icon('plus'), t('training.new'));
  $('#view').append(h('div', { class: 'wall' }, pageHead(h('h1', {}, t('training.title')), items.length ? add : null), items.length
    ? h('div', { class: 'cards' }, items.map((x) => h('button', { class: 'card', 'data-id': x.id, onclick: () => openTraining(x.id) },
      h('div', { class: `mosaic n${Math.min(4, x.images.length)}` }, x.images.slice(0, 4).map((im) => h('img', { src: `/images/${im.id}`, alt: '', loading: 'lazy' }))),
      h('b', {}, x.name || t('training.unnamed')), h('span', {}, stateOf(x)))))
    : h('div', { class: 'intro' }, h('p', {}, t('training.intro1')), h('p', {}, t('training.intro2')),
      trainable().length ? add : [h('p', { class: 'warn' }, t('training.none')), h('button', { class: 'btn main', onclick: showModels }, t('pick.manage'))])));
});
const newTraining = guard(async () => openTraining((await api('POST', '/api/trainings', { model: (trainable().find((m) => m.id === status.model) ?? trainable()[0]).id })).id));
const openTraining = guard(async (id) => {
  await saveDraft();
  const x = await api('GET', `/api/trainings/${id}`);
  const made = x.status === 'done' ? (await api('GET', '/api/gallery')).filter((i) => i.trainingId === id) : [];
  chat = null; training = x;
  show(x.status === 'done' ? 'trained' : 'training');
  $('#view').append(({ draft: draftView, done: () => trainedView(made) }[x.status] ?? studyView)());
  if (x.status === 'running' || x.status === 'paused') startStudy();
  if (x.status === 'draft') { drawSamples(); drawPack(); }
  if (x.status === 'done') prompt.focus();
});
const removeTraining = guard(async (x) => {
  if (!await ask(t('training.deleteTitle'), x.status === 'draft' ? t('training.deleteDraft') : t('training.deleteDone', { name: x.name }), t('delete'))) return;
  clearTimeout(draftTimer); unsaved = null;
  await api('DELETE', `/api/trainings/${x.id}`);
  showTraining();
});
const back = () => h('button', { class: 'from', onclick: async () => { await saveDraft(); showTraining(); } }, icon('prev'), t('training.title'));
const bin = () => h('button', { class: 'icon', 'aria-label': t('training.delete'), title: t('training.delete'), onclick: () => removeTraining(training) }, icon('trash'));

// Preparazione: ogni modifica si salva da sola.
let draftTimer, unsaved = null;
const editDraft = () => { unsaved = training; clearTimeout(draftTimer); draftTimer = setTimeout(guard(saveDraft), 500); syncStart(); };
async function saveDraft() {
  if (!unsaved) return;
  const { id, name, phrase, steps, model, images } = unsaved;
  clearTimeout(draftTimer); unsaved = null;
  await api('PATCH', `/api/trainings/${id}`, { name, phrase, steps, model, captions: Object.fromEntries(images.map((i) => [i.id, i.caption])) });
}
function draftView() {
  const x = training;
  const field = (key, props) => h('input', { type: 'text', autocomplete: 'off', value: x[key], oninput: (e) => { x[key] = e.target.value; editDraft(); }, ...props });
  const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, hidden: true, onchange: (e) => { addImages([...e.target.files]); e.target.value = ''; } });
  const models = status.models.filter((m) => m.training && (m.installed || m.id === x.model));
  return h('div', { class: 'sheet' }, pageHead(back(), bin()),
    h('h1', {}, t('training.new')),
    h('label', {}, h('b', {}, t('training.name')), field('name', { maxlength: 60, placeholder: t('training.nameHint') })),
    h('label', {}, h('b', {}, t('training.phrase')), field('phrase', { maxlength: 200, placeholder: t('training.phraseHint') }), h('small', {}, t('training.phraseHelp'))),
    h('section', {}, h('b', {}, t('training.images')), h('small', {}, t('training.imagesHelp', { min: MIN_IMAGES })), h('div', { class: 'samples' }), picker),
    h('fieldset', {}, h('legend', {}, t('training.model')), h('div', { class: 'lengths two' }, models.map((m) => h('label', {},
      h('input', { type: 'radio', name: 'model', value: m.id, checked: x.model === m.id, onchange: () => { x.model = m.id; editDraft(); drawPack(); drawLengths(); } }),
      h('b', {}, m.name), fitLine(m.training.fit, { training: true })))), h('small', {}, t('training.modelHelp'))),
    h('section', { id: 'pack', hidden: true }),
    h('fieldset', {}, h('legend', {}, t('training.length')), h('div', { class: 'lengths', id: 'lengths' }, lengths())),
    h('div', { class: 'row' }, h('button', { class: 'btn main', id: 'start', onclick: startTraining }, t('training.start')), h('span', { id: 'why' })));
}
const lengths = () => LENGTHS.map(([v, key]) => h('label', {},
  h('input', { type: 'radio', name: 'steps', value: v, checked: training.steps === v, onchange: () => { training.steps = v; editDraft(); } }),
  h('b', {}, t(`training.${key}`)), h('span', {}, t('training.about', { time: hours(v * paceOf(training)) })), h('small', {}, t(`training.${key}Hint`))));
const drawLengths = () => $('#lengths').replaceChildren(...lengths());
/** Componenti per addestrare il modello scelto: si installano da qui, solo se mancano. */
function drawPack() {
  const box = $('#pack'), m = modelOf(training?.model);
  if (!box || !m) return;
  box.hidden = m.training.ready;
  if (m.training.ready) return;
  const short = lacking(status, m.training.size), error = failure(status, 'pack', m.id);
  box.replaceChildren(h('b', {}, t('training.pack')), h('small', {}, t('training.packHelp', { model: m.name })), error ? h('p', { class: 'warn', role: 'alert' }, error) : '',
    installBar(status, 'pack', m.id) ?? h('div', { class: 'row' }, h('button', { class: 'btn', disabled: !!short, onclick: guard(async () => {
      const { fit } = m.training;
      if (fit.level === 'no' && !await ask(t('model.anyway'), box.previousSibling.querySelector(':has(:checked) .fit > span:last-child').textContent, t('model.anywayYes'), { danger: false })) return;
      play('send'); await api('POST', `/api/packs/${m.id}`);
    }) }, icon('down'), t('model.get', { size: gb(m.training.size) })), short ? h('span', {}, t('model.space', { size: gb(short) })) : ''));
}
const samples = () => training.images.map((im) => h('div', { class: 'sample' }, h('img', { src: `/images/${im.id}`, alt: '' }),
  h('textarea', { rows: 2, maxlength: 600, placeholder: t('training.caption'), 'aria-label': t('training.captionLabel'), oninput: (e) => { im.caption = e.target.value; editDraft(); } }, im.caption),
  h('button', { class: 'drop-it', 'aria-label': t('training.dropImage'), onclick: guard(async () => {
    await api('DELETE', `/api/trainings/${training.id}/images/${im.id}`);
    play('remove');
    training.images = training.images.filter((x) => x !== im); drawSamples();
  }) }, icon('x'))));
function drawSamples() {
  const box = $('.samples');
  if (!box) return;
  box.replaceChildren(...samples(), h('button', { class: 'more', onclick: () => $('.sheet input[type=file]').click() }, icon('plus'), h('span', {}, adding ? t('training.adding', { images: plural(adding) }) : t('training.addImages'))));
  syncStart();
}
let adding = 0;
const addImages = guard(async (files) => {
  const x = training, list = files.filter((f) => f.type.startsWith('image/'));
  adding += list.length; drawSamples();
  try {
    for (const f of list) {
      const small = await shrink(f, true);
      if (small) { x.images.push(await api('POST', `/api/trainings/${x.id}/images`, small.blob)); play('add'); }
      adding--;
      if (training === x) drawSamples();
    }
  } catch (e) { adding = 0; if (training === x) drawSamples(); throw e; }
});
function missing(x) {
  if (adding) return t('missing.wait');
  if (!x.name.trim()) return t('missing.name');
  if (!x.phrase.trim()) return t('missing.phrase');
  if (x.images.length < MIN_IMAGES) return t('missing.images', { images: plural(MIN_IMAGES - x.images.length) });
  const m = modelOf(x.model);
  if (!m?.installed) return t('error.trainingModel', { model: m?.name ?? '' });
  if (!m.training.ready) return t('missing.pack');
  return status.training.active && status.training.active !== x.id ? t('missing.busy') : '';
}
function syncStart() {
  if (!$('#start')) return;
  const why = missing(training);
  $('#start').disabled = !!why;
  $('#why').textContent = why;
}
const startTraining = guard(async () => {
  const { id } = training;
  await saveDraft();
  play('send');
  await api('POST', `/api/trainings/${id}/start`); // la pagina cambia con l'evento del server
});

// Avanzamento: la trama ricompone a turno le immagini che il modello sta studiando.
let studyField = null;
function studyView() {
  return h('div', { class: 'sheet study' }, pageHead(back(), bin()),
    h('div', { class: 'stage' }, h('canvas', { 'aria-hidden': 'true' })),
    h('h1', {}, training.name), h('p', { class: 'now', role: 'status' }),
    h('div', { class: 'bar', role: 'progressbar', 'aria-label': t('study.progress'), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i')),
    h('div', { class: 'row' }), h('p', { class: 'hint' }));
}
function startStudy() {
  const x = training, field = studyField = new DotField($('.stage canvas'), { gap: 12, bleed: 34, radius: 22 });
  let i = 0;
  const next = () => {
    if (studyField !== field) return;
    if (x.images.length) field.preview(`/images/${x.images[i++ % x.images.length].id}`);
    setTimeout(next, 6000);
  };
  next();
  drawStudy();
}
function drawStudy() {
  const x = training, on = x.status === 'running';
  if (!$('.study')) return;
  studyField.progress = 0.35 + 0.5 * (x.step / (x.total || 1));
  $('.now').textContent = x.stopping ? t('study.stopping')
    : on ? (x.step || x.pace ? t('study.step', { i: x.step, n: x.total, time: hours((x.total - x.step) * paceOf(x)) }) : t('study.prepare'))
      : t('study.paused', { i: x.step, n: x.total });
  $('.bar i').style.setProperty('--p', x.step / (x.total || 1));
  $('.bar').setAttribute('aria-valuenow', percent(x));
  const busy = !on && status.training.active;
  $('.study .row').replaceChildren(on
    ? h('button', { class: 'btn', disabled: x.stopping, onclick: guard(() => { play('stop'); return api('POST', `/api/trainings/${x.id}/pause`); }) }, icon('pause'), t('study.pause'))
    : h('button', { class: 'btn main', disabled: !!busy, onclick: guard(() => { play('send'); return api('POST', `/api/trainings/${x.id}/start`); }) }, t('study.resume')));
  const hint = $('.hint');
  hint.classList.toggle('warn', !on && !!x.error);
  hint.textContent = on ? t('study.hint') : x.error ? errorText(x.error) : t(busy ? 'missing.busy' : 'study.saved');
}

function trainedView(made) {
  const x = training;
  return h('div', { class: 'wall' }, pageHead(back(), bin()), h('h1', {}, x.name),
    h('p', { class: 'about' }, t('trained.about', { images: plural(x.images.length), model: modelOf(x.model)?.name ?? '', phrase: x.phrase })),
    h('div', { class: 'strip' }, x.images.map((im) => h('img', { src: `/images/${im.id}`, alt: '', loading: 'lazy' }))),
    made.length ? h('h2', {}, t('trained.made')) : null, made.length ? masonry(made) : null);
}
function onTraining(x) {
  const card = document.querySelector(`.card[data-id="${x.id}"] span`);
  if (card) card.textContent = stateOf(x);
  const here = page === 'training' && training?.id === x.id;
  if (x.status === 'done') { play('ready'); toast(t('trained.ready', { name: x.name })); }
  if (!here) return;
  if (x.status === training.status || $('.study') && x.status !== 'done') { Object.assign(training, x); if ($('.study')) drawStudy(); } else openTraining(x.id);
}

/* ---------- Stato del server ---------- */
function drawEngine() {
  const s = status, e = $('#engine'), tr = s.training, job = s.install.active;
  const p = job?.total ? Math.floor((job.received / job.total) * 100) : 0;
  const now = tr.active ? t('engine.training', { p: percent(tr) }) : job ? t('engine.install', { p }) : t(s.ready ? `engine.${s.engine}` : 'engine.none');
  e.className = `engine ${tr.active || job ? 'starting' : s.engine}`;
  e.title = now;
  e.replaceChildren(h('i'), h('span', {}, now));
}
function onStatus(s) {
  const was = status;
  status = s;
  drawEngine();
  if (!was) return s.settings.onboarded ? goHome() : showSetup();
  // Un modello si riconosce appena finisce di scaricarsi, ovunque ci si trovi.
  for (const m of s.models) if (m.installed && was.models.find((x) => x.id === m.id)?.installed === false && page !== 'setup') { play('ready'); toast(t('install.done', { name: m.name })); }
  const changed = was.model !== s.model || was.models.some((m, i) => m.installed !== s.models[i].installed);
  if (changed) {
    if (!modelInUse()?.refs && refs.length) { refs = []; renderRefs(); }
    renderPickers(); syncSend();
  }
  if (page === 'setup') setup.update();
  if (page === 'models' && (changed || JSON.stringify(was.install) !== JSON.stringify(s.install))) redrawModels();
  if (page === 'training' && training) { syncStart(); drawPack(); if (studyField) drawStudy(); }
}
/** Durante un download si aggiornano solo barra e numeri; la pagina si ridisegna quando cambia qualcos'altro. */
function redrawModels() {
  const a = status.install.active, bar = $('.models .installing'), now = a?.kind === 'model' && progress(status, 'model', a.id);
  const shape = JSON.stringify([status.model, status.models.map((m) => m.installed), a && [a.kind, a.id], status.install.queue, status.install.error]);
  if (bar && now && shape === redrawModels.shape) {
    bar.querySelector('.bar i').style.setProperty('--p', now.p);
    bar.querySelector('.row span').textContent = now.text;
    return;
  }
  redrawModels.shape = shape;
  const view = $('#view'), at = view.scrollTop;
  view.replaceChildren(modelsPage(status));
  view.scrollTop = at;
}

/* ---------- Lingua ---------- */
function drawIdeas() {
  $('#ideas').replaceChildren(...t('ideas').map(([label, text]) => h('button', { type: 'button', onclick: () => { prompt.value = text; grow(); prompt.focus(); } }, label)));
}
/** Dopo un cambio di lingua si riscrive tutto ciò che è sullo schermo, restando dove si era. */
function speak() {
  translatePage(); drawIdeas(); drawSound(); renderPickers();
  if (!status) return;
  drawEngine();
  if (page === 'home') show('home');
  else if (page === 'thread') { const at = $('#view').scrollTop; openThread(chat.messages); $('#view').scrollTop = at; }
  else if (page === 'gallery') showGallery();
  else if (page === 'models') showModels();
  else if (training) openTraining(training.id);
  else if (page === 'training') showTraining();
}
$('#settings').onclick = (e) => {
  e.stopPropagation();
  const box = $('#settings-box'), open = box.querySelector('.menu');
  closeMenus();
  if (open) return;
  openMenu(box, $('#settings'), t('settings'), [
    ...LANGUAGES.map(([code, name]) => ({ label: name, on: code === language(), pick: async () => { await saveDraft(); await setLanguage(code); api('PATCH', '/api/settings', { language: code }).catch(() => {}); speak(); } })),
    { label: t('settings.again'), icon: icon('redo'), plain: true, pick: async () => { await saveDraft(); showSetup(); } },
  ]);
};

/* ---------- Suoni ---------- */
// Ogni azione suona dove avviene; qui solo la scelta di un'opzione. Passare da una pagina all'altra è silenzioso,
// come i gesti intermedi: aprire le opzioni, sfogliare, annullare, scrivere, passare sopra.
document.addEventListener('click', (e) => { if (e.target.closest?.('.menu button:not(.apart), .lengths input')) play('pick'); }, true);
function drawSound() {
  const b = $('#sound'), label = t(soundOn() ? 'sound.off' : 'sound.on');
  b.classList.toggle('off', !soundOn());
  b.title = label; b.setAttribute('aria-label', label);
}
$('#sound').onclick = () => { setSound(!soundOn()); drawSound(); play('ok'); };
drawSound();

/* ---------- Avvio ---------- */
if (navigator.userAgent.includes('imgDOTMac')) document.documentElement.classList.add('mac');
$('#nav-new').onclick = goHome;
$('#nav-gallery').onclick = guard(async () => { await saveDraft(); showGallery(); });
$('#nav-models').onclick = guard(async () => { await saveDraft(); showModels(); });
$('#nav-training').onclick = guard(async () => { await saveDraft(); showTraining(); });
addEventListener('pagehide', () => { saveDraft().catch(() => {}); });
drawIdeas();
renderPickers();
addEventListener('keydown', (e) => {
  if (page === 'setup') return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); goHome(); }
  if ((e.metaKey || e.ctrlKey) && e.key === 'b') { e.preventDefault(); toggleSide(); }
});
translatePage();
grow();
refreshChats().catch(() => {});
const events = new EventSource('/api/events');
let dropped = false;
events.addEventListener('status', (e) => onStatus(JSON.parse(e.data)));
events.addEventListener('training', (e) => onTraining(JSON.parse(e.data)));
events.addEventListener('message', (e) => onMessage(JSON.parse(e.data)));
events.onerror = () => { dropped = true; };
// Dopo un'interruzione gli eventi persi si recuperano rileggendo la conversazione.
events.onopen = () => { if (dropped) { dropped = false; refreshChats(); if (page === 'thread' && chat) openChat(chat.id); if (training && page !== 'thread') openTraining(training.id); } };
