// Avvia l'app con il motore finto su dati temporanei, per lavorare all'interfaccia senza modelli.
//   node test/demo.mjs            modello già installato
//   node test/demo.mjs nuovo      come appena scaricata: configurazione iniziale e download finti
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const fresh = process.argv.includes('nuovo');
const dir = path.join(os.tmpdir(), fresh ? 'imgdot-demo-nuovo' : 'imgdot-demo');
const models = path.join(dir, 'models');
if (fresh) fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(models, { recursive: true });
Object.assign(process.env, {
  IMGDOT_HOME: dir, IMGDOT_PORT: process.env.IMGDOT_PORT ?? (fresh ? '4191' : '4190'), IMGDOT_DATA: path.join(dir, 'data'), IMGDOT_MODELS: models, IMGDOT_TRAINING: path.join(dir, 'training'),
  IMGDOT_ENGINE: path.join(import.meta.dirname, 'fake-engine.mjs'), IMGDOT_TRAINER: path.join(import.meta.dirname, 'fake-trainer.mjs'), FAKE_STEP_MS: process.env.FAKE_STEP_MS ?? '1200',
});
const { FILES, MODELS } = await import('../server/catalog.mjs');
if (fresh) {
  // Al posto di Hugging Face un server locale che regala byte vuoti, con calma.
  const speed = Number(process.env.FAKE_SPEED ?? 24e3); // byte ogni 100 ms; ogni file finto pesa un decimillesimo di quello vero
  const srv = http.createServer((req, res) => {
    const size = Number(new URL(req.url, 'http://x').searchParams.get('size'));
    if (req.method === 'HEAD') { res.writeHead(200, { 'x-linked-size': size, 'x-linked-etag': 'demo' }); return res.end(); }
    let at = Number(req.headers.range.match(/\d+/)[0]);
    res.writeHead(206);
    const t = setInterval(() => { const n = Math.min(speed, size - at); res.write(Buffer.alloc(n)); at += n; if (at >= size) { clearInterval(t); res.end(); } }, 100);
    res.on('close', () => clearInterval(t));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  for (const f of Object.values(FILES)) { f.url = `http://127.0.0.1:${srv.address().port}/?size=${Math.ceil(f.size / 1e4)}`; delete f.sha256; }
} else for (const id of ['flux2-klein-4b', 'dreamshaper-8']) for (const key of Object.values(MODELS.find((m) => m.id === id).files)) fs.writeFileSync(path.join(models, FILES[key].file), '');
await import('../server/server.mjs');
