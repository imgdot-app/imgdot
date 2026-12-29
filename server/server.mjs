import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { config } from './config.mjs';
import { Store, isId } from './store.mjs';
import { Downloads } from './downloads.mjs';
import { Library } from './library.mjs';
import { Packs } from './packs.mjs';
import { DEFAULT_MODEL, loadCatalog } from './catalog.mjs';
import { detect, fit, freeSpace } from './system.mjs';
import { Fail, need } from './fail.mjs';
import { Engine } from './engine.mjs';
import { Trainer, MIN_IMAGES, MAX_IMAGES, withPhrase } from './trainer.mjs';

const RATIOS = { '1:1': [1, 1], '4:5': [4, 5], '2:3': [2, 3], '9:16': [9, 16], '5:4': [5, 4], '3:2': [3, 2], '16:9': [16, 9] };
const QUALITY = ['fast', 'standard', 'high'];
const MAX_BODY = 25e6;

/** Dimensioni con area ≈ base², multiple di 16 come richiede il VAE. */
export function sizeFor(ratio, base) {
  const [a, b] = RATIOS[ratio];
  const w = base * Math.sqrt(a / b);
  const round = (v) => Math.round(v / 16) * 16;
  return [round(w), round((base * base) / w)];
}

// Pixel che il VAE decodifica in una volta senza superare la memoria già usata dai passi del modello.
const TILE_AREA = 1024 * 424;

/**
 * Riquadri per la decodifica finale: fasce larghe quanto il lato corto, il minor numero possibile. Ogni riquadro si regola
 * i colori da solo: con quelli piccoli predefiniti (256 px) comparivano aloni e dominanti, e in Alta servivano 35 s invece di circa 15.
 */
export function tilesFor(width, height) {
  const long = Math.max(width, height), short = Math.min(width, height), overlap = 96;
  let n = 1, tile = long;
  while (short * tile > TILE_AREA) { n++; tile = Math.ceil((long + (n - 1) * overlap) / n / 32) * 32; }
  return {
    enabled: true, // anche con un solo riquadro: i riferimenti possono essere più grandi dell'immagine da creare
    tile_size_w: width >= height ? tile : width, tile_size_h: width >= height ? height : tile,
    target_overlap: n > 1 ? Math.floor(((n * tile - long) / (n - 1) / tile) * 1000) / 1000 : 0.25,
  };
}

const store = new Store(config.dataDir);
const clients = new Set();
const send = (event, data) => {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
};
const catalog = loadCatalog(path.join(config.home, 'catalog.local.json'));
const library = new Library(config.modelsDir, catalog);
const packs = new Packs({ dir: config.trainingDir, scriptsDir: config.scriptsDir, fake: config.fakeTrainer });
library.sys = process.env.IMGDOT_SYSTEM ? JSON.parse(process.env.IMGDOT_SYSTEM) : await detect();

/* ---------- Impostazioni ---------- */
const settingsFile = path.join(config.dataDir, 'settings.json');
const settings = { model: null, language: null, onboarded: false, installs: [] };
try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile, 'utf8'))); } catch {
  // Chi usava già l'app prima della configurazione iniziale non deve rifarla.
  settings.onboarded = store.list().length > 0;
}
function saveSettings(patch) {
  Object.assign(settings, patch);
  fs.writeFileSync(`${settingsFile}.tmp`, JSON.stringify(settings));
  fs.renameSync(`${settingsFile}.tmp`, settingsFile);
}
/** Il modello in uso: quello scelto se c'è ancora, altrimenti il primo installato. */
const currentModel = () => (library.installed(settings.model) ? settings.model : library.models.find((m) => library.installed(m.id))?.id ?? null);

const status = () => {
  const models = library.list().map((m) => {
    const training = library.get(m.id).training;
    return { ...m, training: training && packs.supports(m.id)
      ? { ready: packs.ready(m.id), size: packs.size(m.id), pace: trainer.pace(m.id), fit: fit(training, library.sys, { nvidia: library.sys.os === 'windows' }) } : null };
  });
  return { engine: engine.state, model: currentModel(), ready: !!currentModel(), models, settings, system: { ...library.sys, free: freeSpace(config.modelsDir) }, training: trainer.status(), install: downloads.status() };
};
const pushStatus = () => send('status', status());
const downloads = new Downloads(config.modelsDir, () => {
  // Ciò che si sta installando riprende da solo alla prossima apertura.
  const installs = [downloads.job, ...downloads.queue].filter(Boolean).map(({ kind, id }) => ({ kind, id }));
  if (!closing && JSON.stringify(installs) !== JSON.stringify(settings.installs)) saveSettings({ installs });
  pushStatus();
});
let closing = false;
const trainer = new Trainer({ dataDir: config.dataDir, packs, store, onChange: (t) => { send('training', t); pushStatus(); } });
// La versione per schede grafiche ha bisogno di Vulkan, che arriva con i loro driver.
const vulkan = library.sys.gpu?.vram >= 2 && fs.existsSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'vulkan-1.dll'));
const engine = new Engine({ bin: config.engineCpuPath && !vulkan && fs.existsSync(config.engineCpuPath) ? config.engineCpuPath : config.enginePath, lorasDir: trainer.lorasDir, idleMs: config.engineIdleMs, onChange: pushStatus });

/* ---------- Coda: una generazione alla volta ---------- */
const queue = [];
let current = null;
const emit = (job, live = {}) => send('message', { chatId: job.chat.id, message: job.message, live });

// LiveGen mostra ogni passo a piena risoluzione con il decodificatore leggero (tae). Se manca si usa il VAE, ma solo fino
// a 512 px circa: oltre, a ogni passo chiede da 5 a 8 GB e chiude il motore, quindi resta l'anteprima minuscola (proj).
const FULL_PREVIEW = 512 * 512 * 1.15;
const previewMode = ({ liveGen, width, height }, files) => (!liveGen ? 'proj' : files.tae ? 'tae' : width * height <= FULL_PREVIEW ? 'vae' : 'proj');

/** Conserva l'ultima anteprima di ogni immagine e ne restituisce solo il riferimento: a piena risoluzione pesa troppo per ogni aggiornamento. */
function keepPreview(job, p) {
  if (!p?.b64_json) return undefined;
  const pass = p.pass ?? 1, step = p.step ?? 0;
  if (job.previews.get(pass)?.step !== step) job.previews.set(pass, { step, data: Buffer.from(p.b64_json, 'base64') });
  return Object.fromEntries([...job.previews].map(([k, v]) => [k, v.step]));
}

async function drain() {
  if (current) return;
  while ((current = queue.shift())) {
    const { chat, message: m, controller } = current;
    const job = current;
    const started = Date.now();
    m.status = 'running';
    emit(job, { stage: 'starting' });
    try {
      const { width, height, seed, count } = m.params;
      const training = trainer.get(chat.trainingId);
      const model = library.get(m.params.model), files = library.paths(model.id);
      const images = await engine.generate({
        prompt: training ? withPhrase(training.phrase, m.prompt) : m.prompt,
        lora: training ? [{ path: `${training.id}.safetensors`, multiplier: 1 }] : [],
        width, height, seed,
        batch_count: count,
        ref_images: m.refs.map((id) => fs.readFileSync(store.imageFile(id).path).toString('base64')),
        ...(model.negative && { negative_prompt: model.negative }),
        sample_params: { sample_steps: model.steps, ...(model.method && { sample_method: model.method, scheduler: model.scheduler }), guidance: { txt_cfg: model.cfg } },
        vae_tiling_params: tilesFor(width, height),
        preview: previewMode(m.params, files),
        output_format: 'png',
      }, {
        model: model.id, files, signal: controller.signal,
        onProgress: ({ progress: p, preview }) => emit(job, {
          stage: p?.stage, pass: p?.pass, completed: p?.completed, total: p?.total,
          steps: keepPreview(job, preview), elapsed: Date.now() - started,
        }),
      });
      m.images = images.map((buf, i) => ({ id: store.saveImage(buf), width, height, seed: seed + i }));
      m.status = 'done';
    } catch (e) {
      m.status = controller.signal.aborted ? 'cancelled' : 'error';
      if (m.status === 'error') {
        if (!(e instanceof Fail)) console.error(e);
        m.error = !library.installed(m.params.model) ? { code: 'modelMissing', params: {} } : e instanceof Fail ? e.toJSON() : { code: 'generation', params: {} };
      }
    }
    m.elapsed = Date.now() - started;
    finish(job, chat);
  }
}

function finish(job, chat) {
  if (store.get(chat.id)) {
    store.save(chat);
  } else {
    // Conversazione eliminata durante la generazione: non lasciare file orfani.
    for (const i of job.message.images) fs.rmSync(store.imageFile(i.id)?.path ?? '', { force: true });
  }
  emit(job);
}

function cancel(match) {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (!match(queue[i])) continue;
    const [job] = queue.splice(i, 1);
    job.message.status = 'cancelled';
    finish(job, job.chat);
  }
  if (current && match(current)) current.controller.abort();
}

/* ---------- HTTP ---------- */
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    need(size <= MAX_BODY, 'tooBig', 413);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  need(req.headers['content-type']?.startsWith('application/json'), 'badRequest', 415);
  try { return JSON.parse(await readBody(req)); } catch (e) { if (e instanceof Fail) throw e; throw new Fail('badRequest'); }
}

const training = (id, ...states) => {
  const t = trainer.get(id);
  need(t, 'trainingGone', 404);
  need(!states.length || states.includes(t.status), 'trainingStarted', 409);
  return t;
};
const model = (id) => { const m = library.get(id); need(m, 'notFound', 404); return m; };
const install = {
  model(id) {
    const m = model(id);
    downloads.add({
      kind: 'model', id, files: () => library.wanted(id),
      // Il primo modello installato diventa quello in uso; i successivi solo se chi usa l'app lo sceglie.
      after: () => { if (!library.installed(settings.model)) saveSettings({ model: m.id }); },
    });
  },
  pack(id) {
    need(model(id).training && packs.supports(id), 'notTrainable');
    if (!packs.ready(id)) downloads.add({ kind: 'pack', id, ...packs.install(id) });
  },
};
let preparing = false; // tra la richiesta di avvio e il processo in esecuzione

const routes = {
  'GET /api/trainings': () => trainer.list(),
  'POST /api/trainings': async (req) => {
    const { model } = await readJson(req);
    need(packs.supports(model) && library.get(model)?.training, 'notTrainable');
    return trainer.create(model);
  },
  'GET /api/trainings/:id': (_req, id) => training(id),
  'PATCH /api/trainings/:id': async (req, id) => {
    const t = training(id);
    const b = await readJson(req);
    const text = (v, max) => { need(typeof v === 'string', 'badRequest'); return v.trim().slice(0, max); };
    if (b.name !== undefined) t.name = text(b.name, 60);
    if (b.phrase !== undefined || b.steps !== undefined || b.model !== undefined || b.captions !== undefined) training(id, 'draft');
    if (b.phrase !== undefined) t.phrase = text(b.phrase, 200);
    if (b.steps !== undefined) { need(Number.isInteger(b.steps) && b.steps >= 1 && b.steps <= 3000, 'badRequest'); t.steps = b.steps; }
    if (b.model !== undefined) { need(packs.supports(b.model) && library.get(b.model)?.training, 'notTrainable'); t.model = b.model; }
    for (const im of t.images) if (Object.hasOwn(b.captions ?? {}, im.id)) im.caption = text(b.captions[im.id], 600);
    trainer.save(t);
    return t;
  },
  'POST /api/trainings/:id/images': async (req, id) => {
    const t = training(id, 'draft');
    need(t.images.length < MAX_IMAGES, 'trainingMaxImages', 400, { max: MAX_IMAGES });
    const image = store.saveImage(await readBody(req));
    need(image, 'imageFormat', 415);
    const added = { id: image, caption: '' };
    t.images.push(added);
    trainer.save(t);
    return added;
  },
  'DELETE /api/trainings/:id/images/:id': (_req, id, image) => {
    const t = training(id, 'draft');
    need(t.images.some((im) => im.id === image), 'imageGone', 404);
    t.images = t.images.filter((im) => im.id !== image);
    trainer.save(t);
    fs.rmSync(store.imageFile(image)?.path ?? '', { force: true });
    return { ok: true };
  },
  'POST /api/trainings/:id/start': async (_req, id) => {
    const t = training(id, 'draft', 'paused');
    need(packs.ready(t.model), 'trainingPack', 409);
    need(library.installed(t.model), 'trainingModel', 409, { model: library.get(t.model).name });
    need(t.name && t.phrase, 'trainingIncomplete');
    need(t.images.length >= MIN_IMAGES, 'trainingMinImages', 400, { min: MIN_IMAGES });
    need(!trainer.active && !preparing, 'trainingBusy', 409);
    need(!current && !queue.length, 'generating', 409);
    need(freeSpace(config.dataDir) > 3e9, 'disk', 409, { need: 3e9 });
    preparing = true;
    try {
      await engine.close(); // la memoria basta per una cosa alla volta
      training(id, 'draft', 'paused');
      trainer.start(t);
    } finally { preparing = false; }
    return t;
  },
  'POST /api/trainings/:id/pause': (_req, id) => { trainer.pause(training(id)); return { ok: true }; },
  'DELETE /api/trainings/:id': async (_req, id) => {
    const t = training(id);
    cancel((j) => j.chat.trainingId === id);
    await trainer.remove(t);
    pushStatus();
    return { ok: true };
  },
  'GET /api/status': () => status(),
  'PATCH /api/settings': async (req) => {
    const b = await readJson(req), patch = {};
    if (b.model !== undefined) { need(library.installed(b.model), 'modelMissing', 409); patch.model = b.model; }
    if (b.language !== undefined) { need(/^[a-z]{2}$/.test(b.language), 'badRequest'); patch.language = b.language; }
    if (b.onboarded !== undefined) { need(typeof b.onboarded === 'boolean', 'badRequest'); patch.onboarded = b.onboarded; }
    saveSettings(patch);
    pushStatus();
    return settings;
  },
  'POST /api/models/:key': (_req, id) => {
    install.model(id);
    return { ok: true };
  },
  'DELETE /api/models/:key': async (_req, id) => {
    model(id);
    need(current?.message.params.model !== id && !queue.some((j) => j.message.params.model === id), 'generating', 409);
    need(!downloads.waiting('model', id), 'installing', 409);
    if (engine.model === id) await engine.close(); // su Windows un file aperto non si può togliere
    library.remove(id);
    pushStatus();
    return { ok: true };
  },
  'POST /api/packs/:key': (_req, id) => {
    install.pack(id);
    return { ok: true };
  },
  'DELETE /api/packs/:key': (_req, id) => {
    need(model(id).training && packs.supports(id), 'notTrainable');
    need(!trainer.active && !preparing, 'trainingBusy', 409);
    need(!downloads.waiting('pack', id), 'installing', 409);
    packs.remove(id);
    pushStatus();
    return { ok: true };
  },
  'POST /api/installs/stop': async (req) => { const { kind, id } = await readJson(req); downloads.stop(kind, id); return { ok: true }; },
  'GET /api/chats': () => store.list(),
  'GET /api/gallery': () => store.gallery(),
  'GET /api/chats/:id': (_req, id) => { const c = store.get(id); need(c, 'chatGone', 404); return c; },
  'PATCH /api/chats/:id': async (req, id) => {
    const chat = store.get(id);
    need(chat, 'chatGone', 404);
    const { title } = await readJson(req);
    need(typeof title === 'string' && title.trim(), 'badRequest');
    chat.title = title.trim().slice(0, 80);
    store.save(chat);
    return { ok: true };
  },
  'DELETE /api/chats/:id': (_req, id) => {
    cancel((j) => j.chat.id === id);
    need(store.remove(id), 'chatGone', 404);
    return { ok: true };
  },
  'POST /api/uploads': async (req) => {
    const id = store.saveImage(await readBody(req));
    need(id, 'imageFormat', 415);
    return { id };
  },
  'POST /api/generate': async (req) => {
    const b = await readJson(req);
    const prompt = typeof b.prompt === 'string' ? b.prompt.trim() : '';
    need(prompt && prompt.length <= 4000, 'promptLength', 400, { max: 4000 });
    need(Object.hasOwn(RATIOS, b.ratio) && QUALITY.includes(b.quality), 'badRequest');
    const count = b.count ?? 1;
    need(b.liveGen === undefined || typeof b.liveGen === 'boolean', 'badRequest');
    need(Number.isInteger(count) && count >= 1 && count <= 4, 'badRequest');
    const refs = b.refs ?? [];
    need(Array.isArray(refs) && refs.every((r) => store.imageFile(r)), 'badReference');
    const seed = b.seed ?? randomInt(2 ** 31 - 8);
    need(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31, 'badRequest');
    need(b.chatId == null || store.get(b.chatId), 'chatGone', 404);
    const trainingId = b.chatId == null ? b.trainingId ?? undefined : store.get(b.chatId).trainingId;
    need(!trainingId || trainer.get(trainingId)?.status === 'done', 'trainingUnavailable', 409);
    // Un addestramento vale solo per il modello con cui è nato.
    const id = trainingId ? trainer.get(trainingId).model : b.model ?? currentModel();
    need(id && library.get(id), 'modelNone', 409);
    const model = library.get(id);
    need(library.installed(id), trainingId ? 'trainingModel' : 'modelMissing', 409, { model: model.name });
    need(refs.length <= model.refs, model.refs ? 'maxRefs' : 'noRefs', 400, { max: model.refs, model: model.name });
    need(!trainer.active && !preparing, 'training', 409);

    const chat = store.get(b.chatId) ?? store.create(prompt.replace(/\s+/g, ' ').slice(0, 60), trainingId);
    const [width, height] = sizeFor(b.ratio, model.sizes[b.quality]);
    const now = Date.now();
    const message = {
      id: randomUUID(), role: 'assistant', status: 'queued', created: now, prompt, refs, images: [],
      params: { model: id, steps: model.steps, width, height, seed, count, ratio: b.ratio, quality: b.quality, ...(b.liveGen && { liveGen: true }) },
    };
    chat.messages.push({ id: randomUUID(), role: 'user', created: now, text: prompt, refs }, message);
    chat.updated = now;
    store.save(chat);
    queue.push({ chat, message, previews: new Map(), controller: new AbortController() });
    drain();
    return { chat };
  },
  'POST /api/messages/:id/cancel': (_req, id) => { cancel((j) => j.message.id === id); return { ok: true }; },
};

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'";

async function handle(req, res) {
  // Host e Origin locali: impedisce ad altri siti aperti nel browser di usare l'app.
  const hosts = [`127.0.0.1:${config.port}`, `localhost:${config.port}`];
  need(hosts.includes(req.headers.host), 'forbidden', 403);
  const { origin } = req.headers;
  need(!origin || hosts.some((h) => origin === `http://${h}`), 'forbidden', 403);
  need(req.headers['sec-fetch-site'] !== 'cross-site', 'forbidden', 403);

  const { pathname } = new URL(req.url, 'http://localhost');

  if (pathname === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    res.write(`event: status\ndata: ${JSON.stringify(status())}\n\n`);
    clients.add(res);
    res.on('close', () => clients.delete(res));
    return;
  }

  const image = pathname.match(/^\/images\/([^/]+)$/);
  if (req.method === 'GET' && image) {
    const f = store.imageFile(image[1]);
    need(f, 'imageGone', 404);
    res.writeHead(200, { 'content-type': f.mime, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
    fs.createReadStream(f.path).on('error', () => res.destroy()).pipe(res);
    return;
  }

  const step = pathname.match(/^\/previews\/([^/]+)\/(\d+)\/\d+$/);
  if (req.method === 'GET' && step) {
    const shot = current?.message.id === step[1] && current.previews.get(Number(step[2]));
    need(shot, 'notFound', 404);
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(shot.data);
    return;
  }

  if (pathname.startsWith('/api/')) {
    const parts = pathname.split('/');
    // I modelli hanno un nome, tutto il resto un identificativo casuale.
    const named = ['models', 'packs'].includes(parts[2]) ? parts[3] : null;
    const ids = named ? [named] : parts.filter(isId);
    const key = `${req.method} ${parts.map((p) => (p === named ? ':key' : isId(p) ? ':id' : p)).join('/')}`;
    const route = Object.hasOwn(routes, key) && routes[key];
    need(route, 'notFound', 404);
    const out = JSON.stringify(await route(req, ...ids));
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(out);
    return;
  }

  need(req.method === 'GET', 'notFound', 405);
  const file = path.join(config.webDir, path.normalize(pathname === '/' ? '/index.html' : pathname));
  need(file.startsWith(config.webDir + path.sep) && MIME[path.extname(file)] && fs.existsSync(file), 'notFound', 404);
  res.writeHead(200, { 'content-type': MIME[path.extname(file)], 'cache-control': 'no-cache', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' });
  res.end(fs.readFileSync(file));
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!(e instanceof Fail)) console.error(e);
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(e.status ?? 500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e instanceof Fail ? e.toJSON() : { code: 'internal', params: {} } }));
  });
});
server.on('error', (e) => { console.error(`Avvio non riuscito: ${e.message}`); process.exit(1); });
server.listen(config.port, '127.0.0.1', () => console.log(`imgDOT: http://127.0.0.1:${config.port}`));

for (const { kind, id } of [...settings.installs]) { try { install[kind]?.(id); } catch (e) { console.error(`Installazione non ripresa: ${id}`, e); } }

const shutdown = () => { closing = true; trainer.shutdown(); downloads.stop(); engine.stop(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
// Avviato dalla finestra nativa: se l'app termina, anche in crash, lo stdin si chiude e il server con lei.
if (process.env.IMGDOT_PARENT) process.stdin.resume().on('end', shutdown).on('error', shutdown);
