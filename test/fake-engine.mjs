#!/usr/bin/env node
// Motore finto con la stessa API di sd-server: permette di provare l'app senza i modelli.
import http from 'node:http';
import zlib from 'node:zlib';

const port = Number(process.argv[process.argv.indexOf('--listen-port') + 1]);
const STEP_MS = Number(process.env.FAKE_STEP_MS ?? 40);
const jobs = new Map();

function png(w, h, seed, noise) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  // Paesaggio procedurale: cielo, sole e tre catene di colline.
  const f = (seed % 97) / 97, sun = [0.3 + f * 0.4, 0.42];
  const ridge = (x, k) => 0.5 + k * 0.14 + 0.06 * Math.sin(x * (5 + k * 3) + f * 9 + k) + 0.025 * Math.sin(x * 19 + k * 4);
  for (let y = 0, o = 0; y < h; y++) {
    o++;
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, d = Math.hypot((u - sun[0]) * (w / h), v - sun[1]);
      let c = d < 0.09 ? [255, 236, 190] : [70 + v * 330 + 40 / (d + 0.3), 60 + v * 190 + 22 / (d + 0.3), 130 + v * 40];
      for (let k = 0; k < 3; k++) if (v > ridge(u, k)) c = [120 - k * 42, 66 - k * 16, 110 - k * 26];
      for (let i = 0; i < 3; i++) raw[o++] = Math.min(255, c[i]) * (1 - noise) + Math.random() * 255 * noise;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

async function run(job, req) {
  const wait = () => new Promise((r) => setTimeout(r, STEP_MS));
  const steps = req.sample_params.sample_steps;
  job.status = 'generating';
  job.progress = { stage: 'conditioning', pass: 0, completed: null, total: null };
  await wait(); await wait();
  if (req.prompt === 'FAIL') { job.status = 'failed'; job.error = { message: 'test' }; return; }
  if (req.prompt === 'CRASH') process.exit(1);
  if (req.prompt === 'SLOW') return; // come il motore vero: a metà di una fase non ascolta l'annullamento
  for (let pass = 1; pass <= req.batch_count; pass++) for (let s = 0; s <= steps; s++) {
    if (job.cancel) { job.status = 'cancelled'; return; }
    job.progress = { stage: 'sampling', pass, completed: s, total: steps };
    // Come il motore vero: 'tae' e 'vae' decodificano ogni passo per intero, 'proj' è un'anteprima minuscola.
    const [pw, ph] = req.preview !== 'proj' ? [req.width, req.height] : [Math.round(req.width / 8), Math.round(req.height / 8)];
    if (s) job.preview = { pass, step: s, total_steps: steps, b64_json: png(pw, ph, (req.seed + (pass - 1) * 7919) >>> 0, (1 - s / steps) * 0.8) };
    await wait();
  }
  job.progress = { stage: 'vae_decode', pass: 0, completed: null, total: null };
  await wait();
  job.result = { images: Array.from({ length: req.batch_count }, (_, i) => ({ b64_json: png(req.width, req.height, (req.seed + i * 7919) >>> 0, 0) })) };
  job.status = 'completed';
}

http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const json = (code, o) => { res.writeHead(code); res.end(JSON.stringify(o)); };
  if (req.url === '/sdcpp/v1/capabilities') return json(200, {});
  if (req.url === '/sdcpp/v1/img_gen') {
    const id = `job_${jobs.size}`; const job = { id, status: 'queued' };
    jobs.set(id, job); run(job, JSON.parse(Buffer.concat(chunks)));
    return json(202, { id });
  }
  const [, id, cancel] = req.url.match(/jobs\/(\w+)(\/cancel)?/) ?? [];
  const job = jobs.get(id);
  if (!job) return json(404, {});
  if (cancel) job.cancel = true;
  return json(200, job);
}).listen(port, '127.0.0.1');
