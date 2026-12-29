import { spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { Fail } from './fail.mjs';

const freePort = () => new Promise((resolve, reject) => {
  const s = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

/**
 * Legge un file in parallelo e lo lascia nella cache dei file, che il sistema libera da solo quando serve memoria.
 * Il motore legge a un blocco per volta (circa 0,5 GB/s): trovandolo in cache risparmia circa 7 secondi a immagine.
 */
async function warm(file, signal) {
  const f = await open(file);
  try {
    const { size } = await f.stat(), chunk = 4 << 20;
    let at = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      const buf = Buffer.allocUnsafe(chunk);
      while (at < size && !signal.aborted) { const from = at; at += chunk; await f.read(buf, 0, chunk, from); }
    }));
  } finally { await f.close(); }
}

const FLAGS = { model: '--model', diffusion: '--diffusion-model', llm: '--llm', vae: '--vae', tae: '--tae' };

/** Processo sd-server: parte alla prima richiesta e si chiude da solo quando è inattivo. */
export class Engine {
  constructor({ bin, lorasDir, idleMs, onChange }) {
    Object.assign(this, { bin, lorasDir, idleMs, onChange, state: 'off', child: null, model: null, log: [] });
  }

  setState(s) { if (this.state !== s) { this.state = s; this.onChange(); } }

  /** Avvia il motore con un modello; se ne aveva caricato un altro, prima lo chiude. */
  async ensure(model, files) {
    clearTimeout(this.idleTimer);
    if (this.child && this.state === 'ready' && this.model === model) return;
    if (this.child) await this.close();
    this.model = model;
    this.setState('starting');
    const port = await freePort();
    this.base = `http://127.0.0.1:${port}`;
    this.log = [];
    const script = this.bin.endsWith('.mjs'); // il motore finto delle prove
    const child = spawn(script ? process.execPath : this.bin, [
      ...(script ? [this.bin] : []),
      '--listen-ip', '127.0.0.1', '--listen-port', String(port),
      ...Object.entries(FLAGS).flatMap(([role, flag]) => (files[role] ? [flag, files[role]] : [])),
      ...(files.tae ? ['--taesd-preview-only'] : []),
      // Con poca memoria i pesi restano su disco e ogni componente è caricato solo quando serve.
      '--params-backend', 'disk', '--attn-type', 'off,diffusion=flash',
      '--lora-model-dir', this.lorasDir,
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    let failure = null;
    const keep = (d) => { if (String(d).includes('encode_prompt completed')) this.onEncoded?.(); this.log.push(...d.toString().split('\n').filter(Boolean)); this.log.splice(0, this.log.length - 60); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => { failure = e; });
    child.on('close', (code, sig) => {
      failure ??= new Error(`motore chiuso (${sig ?? code})`);
      if (this.child === child) { this.child = null; this.setState('off'); }
    });
    for (let i = 0; i < 480; i++) {
      if (failure) {
        this.setState('off');
        if (!child.killed) console.error('Motore non avviato:', failure.message, '\n' + this.log.join('\n'));
        throw new Fail('engineStart');
      }
      try {
        if ((await fetch(`${this.base}/sdcpp/v1/capabilities`)).ok) { this.setState('ready'); return; }
      } catch { /* non ancora in ascolto */ }
      await sleep(250);
    }
    this.stop();
    throw new Fail('engineSilent');
  }

  release() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stop(), this.idleMs);
    this.idleTimer.unref();
  }

  stop() { clearTimeout(this.idleTimer); this.child?.kill(); }

  /** Chiude il motore e attende che abbia liberato la memoria. */
  async close() {
    const { child } = this;
    if (!child) return;
    const closed = new Promise((r) => { child.once('close', r); });
    this.stop();
    await closed;
  }

  async call(path, body) {
    const res = await fetch(this.base + path, body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) { console.error(`Motore ${path}: ${res.status} ${text.slice(0, 500)}`); throw new Fail('engineRefused'); }
    return JSON.parse(text);
  }

  /**
   * Genera un lotto con il modello indicato, di cui `files` elenca i percorsi. `signal` annulla; `onProgress` riceve fase, passi e anteprima.
   * L'annullamento chiude il motore: la sua API lo ascolta solo tra una fase e l'altra, anche decine di secondi dopo.
   * Costa poco, perché i pesi stanno su disco e vengono comunque riletti a ogni richiesta.
   */
  async generate(req, { model, files, signal, onProgress }) {
    const halt = () => this.child?.kill('SIGKILL');
    signal.addEventListener('abort', halt, { once: true });
    // Un file alla volta: il modello che disegna si legge solo quando quello del testo ha lasciato libera la memoria.
    const ahead = (file) => warm(file, signal).catch(() => { /* è solo un anticipo: il motore legge comunque da sé */ });
    let encoded = false;
    this.onEncoded = () => { if (!encoded && files.diffusion) { encoded = true; ahead(files.diffusion); } };
    try {
      signal.throwIfAborted();
      await this.ensure(model, files);
      signal.throwIfAborted();
      const { id } = await this.call('/sdcpp/v1/img_gen', req);
      ahead(files.llm ?? files.model);
      for (;;) {
        signal.throwIfAborted();
        const job = await this.call(`/sdcpp/v1/jobs/${id}`);
        if (job.status === 'completed') return job.result.images.map((i) => Buffer.from(i.b64_json, 'base64'));
        if (job.status === 'cancelled') throw new DOMException('Annullato', 'AbortError');
        if (job.status === 'failed') {
          console.error('Generazione fallita:', job.error, '\n' + this.log.slice(-15).join('\n'));
          throw new Fail('generation');
        }
        onProgress(job);
        await sleep(400, undefined, { signal });
      }
    } catch (e) {
      if (signal.aborted) {
        await this.close(); // la memoria dev'essere libera prima della prossima creazione
        throw new DOMException('Annullato', 'AbortError');
      }
      if (!this.child && e.name !== 'AbortError') throw new Fail('engineCrash');
      throw e;
    } finally {
      signal.removeEventListener('abort', halt);
      this.onEncoded = null;
      this.release();
    }
  }
}
