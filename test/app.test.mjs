import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { FILES, MODELS, loadCatalog } from '../server/catalog.mjs';
import { Library } from '../server/library.mjs';
import { fit, pickGpu, recommend } from '../server/system.mjs';
import { Downloads } from '../server/downloads.mjs';
import { Store } from '../server/store.mjs';

const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imgdot-test-'));
const port = 4199;
const url = `http://127.0.0.1:${port}`;
let proc;

const api = async (method, p, body, headers = {}) => {
  const res = await fetch(url + p, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const generate = (over = {}) => api('POST', '/api/generate', { prompt: 'un faro', ratio: '1:1', quality: 'fast', ...over });
const settled = async (chatId) => {
  for (let i = 0; i < 100; i++) {
    const { body } = await api('GET', `/api/chats/${chatId}`);
    const m = body.messages.at(-1);
    if (!['queued', 'running'].includes(m.status)) return m;
    await sleep(100);
  }
  throw new Error('timeout');
};

before(async () => {
  const models = path.join(tmp, 'models');
  fs.mkdirSync(models);
  for (const id of ['flux2-klein-4b', 'dreamshaper-8']) for (const key of Object.values(MODELS.find((m) => m.id === id).files)) fs.writeFileSync(path.join(models, FILES[key].file), 'x');
  proc = spawn('node', [path.join(root, 'server/server.mjs')], {
    env: { ...process.env, IMGDOT_HOME: tmp, IMGDOT_PORT: port, IMGDOT_DATA: path.join(tmp, 'data'), IMGDOT_MODELS: models, IMGDOT_TRAINING: path.join(tmp, 'training'), IMGDOT_ENGINE: path.join(root, 'test/fake-engine.mjs'), IMGDOT_TRAINER: path.join(root, 'test/fake-trainer.mjs'), IMGDOT_SYSTEM: JSON.stringify({ os: 'mac', chip: 'Apple M2', ram: 8, gpu: null }) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { await fetch(url); return; } catch { await sleep(100); } }
});
after(() => { proc?.kill(); fs.rmSync(tmp, { recursive: true }); });

test('genera, salva le immagini e le mostra in galleria', async () => {
  const { body } = await generate({ count: 2, ratio: '16:9', quality: 'standard', seed: 7 });
  const m = await settled(body.chat.id);
  assert.equal(m.status, 'done');
  assert.deepEqual(m.images.map((i) => i.seed), [7, 8]);
  assert.equal(m.images[0].width % 16, 0);
  const img = await fetch(`${url}/images/${m.images[0].id}`);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await api('GET', '/api/gallery')).body.length, 2);

  const edit = await generate({ chatId: body.chat.id, refs: [m.images[0].id] });
  assert.equal(edit.body.chat.messages.length, 4);
  assert.equal((await settled(body.chat.id)).status, 'done');

  assert.equal((await api('DELETE', `/api/chats/${body.chat.id}`)).status, 200);
  assert.equal((await fetch(`${url}/images/${m.images[0].id}`)).status, 404);
});

test('LiveGen: ogni passo è a piena risoluzione; senza decodificatore leggero solo dove la memoria basta', async () => {
  const watch = async (over) => {
    const stop = new AbortController();
    const seen = new Map(); // `${pass}/${step}` → larghezza dell'anteprima
    const events = await fetch(`${url}/api/events`, { signal: stop.signal });
    const { body } = await generate({ count: 2, ...over });
    const m = body.chat.messages.at(-1);
    let text = '';
    for await (const c of events.body.pipeThrough(new TextDecoderStream())) {
      text += c;
      const all = text.split('\n\n'); text = all.pop();
      let over = false;
      for (const e of all) {
        if (!e.startsWith('event: message')) continue;
        const d = JSON.parse(e.slice(e.indexOf('data: ') + 6));
        assert.ok(e.length < 5000, 'gli aggiornamenti restano leggeri');
        if (d.message.id !== m.id) continue;
        if (d.message.status === 'done') over = true;
        for (const [pass, step] of Object.entries(d.live.steps ?? {})) {
          if (seen.has(`${pass}/${step}`)) continue;
          const res = await fetch(`${url}/previews/${m.id}/${pass}/${step}`);
          if (res.ok) seen.set(`${pass}/${step}`, Buffer.from(await res.arrayBuffer()).readUInt32BE(16));
        }
      }
      if (over) break;
    }
    stop.abort();
    assert.equal((await fetch(`${url}/previews/${m.id}/1/4`)).status, 404); // finita la creazione non resta nulla
    return { m, widths: new Set(seen.values()), passes: new Set([...seen.keys()].map((k) => k[0])) };
  };
  const liveGen = await watch({ liveGen: true });
  assert.equal(liveGen.m.params.liveGen, true);
  assert.deepEqual([...liveGen.widths], [512]);
  assert.ok(liveGen.passes.size >= 1);
  assert.deepEqual([...(await watch({ liveGen: true, quality: 'high' })).widths], [1024]);
  const tae = path.join(tmp, 'models', FILES.taef2.file);
  fs.renameSync(tae, `${tae}.off`); // è facoltativo: senza, l'app resta pronta
  assert.equal((await api('GET', '/api/status')).body.ready, true);
  assert.deepEqual([...(await watch({ liveGen: true, quality: 'high' })).widths], [128]);
  assert.deepEqual([...(await watch({ liveGen: true })).widths], [512]);
  fs.renameSync(`${tae}.off`, tae);
  const plain = await watch({});
  assert.equal(plain.m.params.liveGen, undefined);
  assert.deepEqual([...plain.widths], [64]);
  assert.equal((await generate({ liveGen: 'sì' })).status, 400);
});

test('annulla sia il lavoro in corso sia quello in coda', async () => {
  const a = (await generate({ count: 4 })).body.chat;
  const b = (await generate()).body.chat;
  await sleep(150);
  for (const c of [b, a]) await api('POST', `/api/messages/${c.messages.at(-1).id}/cancel`);
  assert.equal((await settled(a.id)).status, 'cancelled');
  assert.equal((await settled(b.id)).status, 'cancelled');
});

test('l’interruzione è immediata anche a metà di una fase, e poi si può creare subito', async () => {
  const c = (await generate({ prompt: 'SLOW' })).body.chat;
  await sleep(600);
  const next = (await generate()).body.chat;
  const t = Date.now();
  await api('POST', `/api/messages/${c.messages.at(-1).id}/cancel`);
  assert.equal((await settled(c.id)).status, 'cancelled');
  assert.ok(Date.now() - t < 1000, `interrotta in ${Date.now() - t} ms`);
  assert.equal((await settled(next.id)).status, 'done');
});

test('un errore o un crash del motore non blocca le richieste successive', async () => {
  assert.equal((await settled((await generate({ prompt: 'FAIL' })).body.chat.id)).status, 'error');
  const crash = await settled((await generate({ prompt: 'CRASH' })).body.chat.id);
  assert.equal(crash.status, 'error');
  assert.equal(crash.error.code, 'engineCrash');
  assert.equal((await settled((await generate()).body.chat.id)).status, 'done');
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const newTraining = async (over = {}, images = 4) => {
  const { id } = (await api('POST', '/api/trainings', { model: 'flux2-klein-4b' })).body;
  for (let i = 0; i < images; i++) await fetch(`${url}/api/trainings/${id}/images`, { method: 'POST', body: PNG });
  await api('PATCH', `/api/trainings/${id}`, { name: 'Faro', phrase: 'stile faro', steps: 8, ...over });
  return id;
};
const act = (id, what) => api('POST', `/api/trainings/${id}/${what}`);
const until = async (id, ...states) => {
  for (let i = 0; i < 100; i++) {
    const t = (await api('GET', `/api/trainings/${id}`)).body;
    if (states.includes(t.status)) return t;
    await sleep(50);
  }
  throw new Error('timeout');
};

test('addestra, mette in pausa, riprende dal punto giusto e crea con il risultato', async () => {
  const id = await newTraining({ steps: 40 });
  const { images } = (await api('GET', `/api/trainings/${id}`)).body;
  await api('PATCH', `/api/trainings/${id}`, { captions: { [images[0].id]: 'di notte' } });
  assert.equal((await act(id, 'start')).status, 200);
  const caption = (n) => fs.readFileSync(path.join(tmp, 'data/trainings', id, `run/data/00${n}.txt`), 'utf8');
  assert.equal(caption(1), 'stile faro, di notte');
  assert.equal(caption(2), 'stile faro');

  // Durante l'addestramento la memoria non basta per creare, né per un secondo addestramento.
  assert.equal((await generate()).status, 409);
  assert.equal((await act(await newTraining(), 'start')).status, 409);
  assert.equal((await api('PATCH', `/api/trainings/${id}`, { phrase: 'altro' })).status, 409);

  await sleep(300);
  await act(id, 'pause');
  const paused = await until(id, 'paused');
  assert.ok(paused.step > 0 && paused.step < 40);
  assert.equal(paused.error, null);
  assert.equal((await settled((await generate()).body.chat.id)).status, 'done');

  await act(id, 'start');
  const done = await until(id, 'done');
  assert.equal(done.step, 40);
  assert.ok(fs.existsSync(path.join(tmp, 'data/loras', `${id}.safetensors`)));
  assert.ok(!fs.existsSync(path.join(tmp, 'data/trainings', id, 'run')));

  const { chat } = (await generate({ trainingId: id })).body;
  assert.equal(chat.trainingId, id);
  assert.equal((await settled(chat.id)).status, 'done');
  // Nella stessa conversazione resta lo stesso addestramento; eliminato quello, le immagini restano.
  assert.equal((await generate({ chatId: chat.id })).status, 200);
  await settled(chat.id);
  assert.equal((await api('DELETE', `/api/trainings/${id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(tmp, 'data/loras', `${id}.safetensors`)));
  assert.equal((await fetch(`${url}/images/${images[0].id}`)).status, 404);
  assert.equal((await api('GET', `/api/chats/${chat.id}`)).status, 200);
  assert.equal((await generate({ chatId: chat.id })).status, 409);
});

test('addestramento: controlla i dati, sopravvive a un crash e si elimina mentre lavora', async () => {
  assert.equal((await act(await newTraining({}, 3), 'start')).status, 400);
  assert.equal((await act(await newTraining({ phrase: ' ' }), 'start')).status, 400);
  assert.equal((await api('PATCH', `/api/trainings/${await newTraining()}`, { steps: 1e9 })).status, 400);
  assert.equal((await generate({ trainingId: await newTraining() })).status, 409);

  const bad = await newTraining({ phrase: 'CRASH' });
  await act(bad, 'start');
  assert.equal((await until(bad, 'paused')).error.code, 'trainingCrash');

  const id = await newTraining({ steps: 400 });
  await act(id, 'start');
  await sleep(150);
  assert.equal((await api('DELETE', `/api/trainings/${id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(tmp, 'data/trainings', id)));
  assert.equal((await settled((await generate()).body.chat.id)).status, 'done');
});

test('rifiuta richieste non valide o provenienti da altri siti', async () => {
  for (const bad of [{ prompt: ' ' }, { ratio: 'constructor' }, { quality: '4k' }, { count: 9 }, { refs: ['../../x'] }, { seed: -4 }]) {
    assert.equal((await generate(bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await api('GET', '/api/chats', undefined, { origin: 'http://evil.test' })).status, 403);
  const rebound = await new Promise((r) => http.get(`${url}/api/chats`, { agent: false, headers: { host: 'evil.test' } }, (x) => { x.resume(); r(x.statusCode); }));
  assert.equal(rebound, 403);
  assert.equal((await fetch(`${url}/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${url}/api/uploads`, { method: 'POST', body: '<svg onload=alert(1)>' })).status, 415);
});

test('una conversazione interrotta dalla chiusura torna in uno stato finale', () => {
  const dir = path.join(tmp, 'store');
  const s = new Store(dir);
  const c = s.create('x');
  c.messages.push({ role: 'assistant', status: 'running', images: [] });
  s.save(c);
  assert.equal(new Store(dir).get(c.id).messages[0].status, 'cancelled');
});

test('ogni modello usa le sue impostazioni; i riferimenti solo dove sono previsti', async () => {
  const m = await settled((await generate({ model: 'dreamshaper-8', quality: 'high' })).body.chat.id);
  assert.equal(m.status, 'done');
  assert.deepEqual([m.params.model, m.params.steps, m.params.width], ['dreamshaper-8', 24, 768]);
  const no = await generate({ model: 'dreamshaper-8', refs: [m.images[0].id] });
  assert.deepEqual([no.status, no.body.error.code], [400, 'noRefs']);
  assert.equal((await generate({ model: 'sdxl-base' })).body.error.code, 'modelMissing');
  assert.equal((await generate({ model: '__proto__' })).status, 409);
  assert.equal((await api('POST', '/api/trainings', { model: 'dreamshaper-8' })).body.error.code, 'notTrainable');
});

test('impostazioni: il modello in uso si cambia e, se viene tolto, se ne usa un altro', async () => {
  assert.equal((await api('GET', '/api/status')).body.model, 'flux2-klein-4b');
  assert.equal((await api('PATCH', '/api/settings', { model: 'sdxl-base' })).status, 409);
  assert.equal((await api('PATCH', '/api/settings', { model: 'dreamshaper-8', language: 'en', onboarded: true })).status, 200);
  let s = (await api('GET', '/api/status')).body;
  assert.deepEqual([s.model, s.settings.language, s.settings.onboarded], ['dreamshaper-8', 'en', true]);
  assert.equal((await api('DELETE', '/api/models/dreamshaper-8')).status, 200);
  s = (await api('GET', '/api/status')).body;
  assert.equal(s.model, 'flux2-klein-4b');
  assert.equal(s.models.find((m) => m.id === 'dreamshaper-8').installed, false);
  assert.equal((await api('DELETE', '/api/models/inesistente')).status, 404);
  assert.equal((await api('PATCH', '/api/settings', { language: '../x' })).status, 400);
});

test('consigli: dipendono dalla memoria del computer e dalla scheda grafica', () => {
  const level = (id, sys, opt, key = 'needs') => fit(MODELS.find((m) => m.id === id)[key], sys, opt);
  const mac = (ram) => ({ os: 'mac', ram }), pc = (vram, nvidia = true, ram = 16) => ({ os: 'windows', ram, gpu: vram ? { vram, nvidia } : null });
  assert.equal(level('flux2-klein-4b', mac(8)).level, 'good');
  assert.equal(level('z-image-turbo', mac(8)).level, 'slow');
  assert.deepEqual(level('ernie-image-turbo', mac(8)), { level: 'no', why: 'ram', have: 8, need: 12 });
  assert.equal(level('sdxl-base', pc(12)).level, 'good');
  assert.equal(level('flux2-klein-4b', pc(0)).level, 'no');
  assert.equal(level('dreamshaper-8', pc(0)).why, 'cpu');
  assert.equal(level('dreamshaper-8', pc(0)).level, 'slow');
  assert.equal(level('flux2-klein-4b', pc(16, false), { nvidia: true }, 'training').why, 'nvidia');
  assert.equal(level('flux2-klein-4b', { ...mac(32), old: true }).why, 'old');
  const best = (sys) => recommend(MODELS.map((m) => ({ id: m.id, size: FILES[m.files.model ?? m.files.diffusion].size, fit: fit(m.needs, sys) })));
  assert.equal(best(mac(8)), 'flux2-klein-4b');
  assert.equal(best(pc(0)), 'dreamshaper-8');
  assert.equal(best(pc(0, false, 4)), null);
  const gpu = pickGpu('[{"DriverDesc":"Intel(R) UHD Graphics","Memory":1073741824},{"DriverDesc":"NVIDIA GeForce RTX 4070","Memory":12878610432}]');
  assert.deepEqual(gpu, { name: 'NVIDIA GeForce RTX 4070', vram: 12, nvidia: true });
  assert.equal(pickGpu(''), null);
});

test('libreria: i file condivisi si scaricano una volta e restano finché servono a qualcuno', () => {
  const dir = path.join(tmp, 'lib'), local = path.join(tmp, 'locale.json');
  fs.writeFileSync(local, JSON.stringify({ files: { mio: { file: 'mio.gguf', size: 1 } }, models: { 'flux2-klein-4b': { llm: 'mio' } } }));
  assert.ok(new Library(dir, loadCatalog(local)).file('mio').endsWith('mio.gguf'));
  const lib = new Library(dir, loadCatalog(path.join(tmp, 'assente.json')));
  const install = (id) => lib.wanted(id).forEach((f) => fs.writeFileSync(f.target, 'x'));
  install('flux2-klein-4b');
  assert.ok(!lib.wanted('z-image-turbo').some((f) => f.file === FILES['qwen3-4b'].file));
  install('z-image-turbo');
  lib.remove('flux2-klein-4b');
  assert.equal(lib.installed('flux2-klein-4b'), false);
  assert.equal(lib.installed('z-image-turbo'), true);
  for (const m of MODELS) for (const key of Object.values(m.files)) assert.match(FILES[key].sha256, /^[a-f0-9]{64}$/, key);
});

test('installazione: riprende da un file parziale, verifica l’impronta, segue la coda e si ferma', async (t) => {
  const data = Buffer.alloc(300_000, 'imgdot');
  const good = createHash('sha256').update(data).digest('hex');
  let range, slow = false;
  const srv = http.createServer((req, res) => {
    if (req.url === '/gated') { res.writeHead(401); return res.end(); }
    if (req.url === '/old') { res.writeHead(307, { location: '/new' }); return res.end(); }
    if (req.method === 'HEAD') { res.writeHead(302, { location: '/cdn', 'x-linked-etag': `"${good}"`, 'x-linked-size': data.length }); return res.end(); }
    range = req.headers.range;
    const body = data.subarray(Number(range.match(/\d+/)[0]));
    res.writeHead(206);
    if (slow) return res.write(body.subarray(0, 5000));
    res.end(body);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const dir = path.join(tmp, 'dl'), d = new Downloads(dir);
  const job = (id, p, sha256) => ({ kind: 'model', id, files: () => [{ url: `http://127.0.0.1:${srv.address().port}${p}`, target: path.join(dir, `${id}.bin`), size: data.length, sha256 }] });

  fs.writeFileSync(path.join(dir, 'a.bin.part'), data.subarray(0, 1000));
  let after = 0;
  d.add({ ...job('a', '/old'), after: () => { after++; } });
  d.add({ ...job('a', '/old') }); // già in coda
  await d.add(job('b', '/new', good));
  assert.deepEqual([d.error, after, range], [null, 1, 'bytes=0-']);
  assert.ok(data.equals(fs.readFileSync(path.join(dir, 'a.bin'))) && data.equals(fs.readFileSync(path.join(dir, 'b.bin'))));

  await d.add(job('c', '/new', '0'.repeat(64)));
  assert.equal(d.error.code, 'checksum');
  assert.ok(!fs.existsSync(path.join(dir, 'c.bin')) && !fs.existsSync(path.join(dir, 'c.bin.part')));
  await d.add(job('g', '/gated'));
  assert.equal(d.error.code, 'gated');

  slow = true;
  const run = d.add(job('s', '/new'));
  while (!fs.existsSync(path.join(dir, 's.bin.part'))) await sleep(20);
  await sleep(50);
  d.stop('model', 's');
  await run;
  assert.equal(d.error, null);
  assert.equal(d.status().active, null);
  assert.ok(fs.statSync(path.join(dir, 's.bin.part')).size > 0, 'la parte scaricata resta');
  slow = false;
  await d.add(job('s', '/new'));
  assert.ok(data.equals(fs.readFileSync(path.join(dir, 's.bin'))));
});

test('lingue: stesse voci, stessi segnaposto, nessun testo mancante nel codice', async () => {
  const dir = path.join(root, 'web/lang'), all = {};
  for (const f of fs.readdirSync(dir)) all[f] = (await import(pathToFileURL(path.join(dir, f)))).default;
  const marks = (v) => [...new Set(JSON.stringify(v).match(/\{\w+\}/g))].sort().join();
  for (const [f, words] of Object.entries(all)) {
    assert.deepEqual(Object.keys(words).sort(), Object.keys(all['en.js']).sort(), f);
    for (const k in words) if (k !== 'images') assert.equal(marks(words[k]), marks(all['en.js'][k]), `${f}: ${k}`);
  }
  const web = ['index.html', ...fs.readdirSync(path.join(root, 'web')).filter((f) => f.endsWith('.js'))].map((f) => fs.readFileSync(path.join(root, 'web', f), 'utf8')).join('\n');
  for (const [, k] of web.matchAll(/(?:\bt\(|data-t(?:-title|-label)?=)['"]([\w.:-]+)['"]/g)) assert.ok(k in all['en.js'], `voce usata ma assente: ${k}`);
  const server = fs.readdirSync(path.join(root, 'server')).map((f) => fs.readFileSync(path.join(root, 'server', f), 'utf8')).join('\n');
  for (const [, k] of server.matchAll(/(?:new Fail\(|need\(.*?, )'(\w+)'/g)) assert.ok(`error.${k}` in all['en.js'], `errore senza testo: ${k}`);
});
