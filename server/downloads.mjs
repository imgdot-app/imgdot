import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { Fail } from './fail.mjs';
import { freeSpace } from './system.mjs';

const RESERVE = 1e9; // spazio che resta libero sul disco

/** Installazioni, una alla volta: modelli e componenti per l'addestramento. Si possono mettere in coda e riprendere. */
export class Downloads {
  constructor(dir, onChange = () => {}) {
    Object.assign(this, { dir, onChange, queue: [], job: null, error: null });
    fs.mkdirSync(dir, { recursive: true });
  }

  status() {
    const j = this.job;
    return { active: j ? { kind: j.kind, id: j.id, phase: j.phase, received: j.done + j.received, total: j.total } : null, queue: this.queue.map(({ kind, id }) => ({ kind, id })), error: this.error };
  }

  waiting(kind, id) { return [this.job, ...this.queue].some((j) => j?.kind === kind && j.id === id); }

  /**
   * Mette in coda un'installazione. `files()` elenca ciò che manca: { url, target, size, sha256 }; `after(report, signal)` completa il lavoro.
   * Idempotente se già in coda.
   */
  add({ kind, id, files, after, extra = 0 }) {
    if (this.waiting(kind, id)) return this.running;
    this.error = null;
    this.queue.push({ kind, id, files, after, extra, phase: 'connect', done: 0, received: 0, total: 0, abort: new AbortController() });
    this.onChange();
    return this.running ??= this.drain().finally(() => { this.running = null; });
  }

  async drain() {
    while ((this.job = this.queue.shift())) {
      const job = this.job, { signal } = job.abort;
      try {
        const files = await job.files(signal);
        job.total = files.reduce((n, f) => n + f.size, 0);
        const had = files.reduce((n, f) => n + sizeOf(`${f.target}.part`), 0), missing = job.total - had + job.extra + RESERVE;
        if (freeSpace(this.dir) < missing) throw new Fail('disk', { need: missing });
        for (const f of files) { await this.fetchFile(job, f); job.done += f.size; job.received = 0; }
        await job.after?.((phase) => { job.phase = phase; this.onChange(); }, signal);
      } catch (e) {
        if (!signal.aborted) {
          if (!(e instanceof Fail)) console.error('Installazione:', e);
          this.error = { kind: job.kind, id: job.id, ...(e instanceof Fail ? e.toJSON() : { code: 'network', params: {} }) };
          this.queue.length = 0; // stesso disco, stessa rete: gli altri fallirebbero allo stesso modo
        }
      }
      this.job = null;
      this.onChange();
    }
  }

  /** Ferma un'installazione, o tutte. Ciò che è già scaricato resta e la prossima volta si riparte da lì. */
  stop(kind, id) {
    const match = (j) => !kind || (j.kind === kind && j.id === id);
    this.queue = this.queue.filter((j) => !match(j));
    if (this.job && match(this.job)) this.job.abort.abort();
    this.onChange();
  }

  async fetchFile(job, f) {
    const { signal } = job.abort;
    // Il redirect resta manuale per leggere impronta e dimensione dichiarate da Hugging Face.
    // I repository rinominati aggiungono un redirect interno, sempre verso lo stesso host.
    let url = f.url;
    let head = await fetch(url, { method: 'HEAD', redirect: 'manual', signal });
    for (let i = 0; i < 3 && head.status >= 300 && head.status < 400 && !head.headers.has('x-linked-etag'); i++) {
      const next = new URL(head.headers.get('location'), url);
      if (next.host !== new URL(f.url).host) break;
      url = next.href;
      head = await fetch(url, { method: 'HEAD', redirect: 'manual', signal });
    }
    if (head.status === 401 || head.status === 403) throw new Fail('gated', { page: f.page });
    if (head.status >= 400) throw new Fail('http', { status: head.status });
    // L'impronta scritta nel catalogo vale più di quella dichiarata: un file sostituito all'origine non passa.
    const sha = f.sha256 ?? head.headers.get('x-linked-etag')?.replaceAll('"', '');
    const total = Number(head.headers.get('x-linked-size')) || f.size;

    fs.mkdirSync(path.dirname(f.target), { recursive: true });
    const part = `${f.target}.part`, hash = createHash('sha256');
    let received = 0;
    const tell = (phase) => { job.phase = phase; job.received = received; this.onChange(); };
    if (fs.existsSync(part)) {
      tell('verify');
      for await (const c of fs.createReadStream(part, { highWaterMark: 1 << 22 })) {
        signal.throwIfAborted();
        hash.update(c);
        received += c.length;
      }
    }
    if (received > total) { fs.rmSync(part); return this.fetchFile(job, f); }

    tell('download');
    if (received < total) {
      const res = await fetch(url, { headers: { range: `bytes=${received}-`, 'accept-encoding': 'identity' }, signal });
      if (res.status !== 206 && !(res.status === 200 && received === 0)) throw new Fail('http', { status: res.status });
      const out = fs.createWriteStream(part, { flags: 'a' });
      let last = 0;
      try {
        for await (const chunk of res.body) {
          hash.update(chunk);
          received += chunk.length;
          if (!out.write(chunk)) await once(out, 'drain');
          if (Date.now() - last > 400) { last = Date.now(); tell('download'); }
        }
      } finally {
        out.end();
        await once(out, 'close');
      }
    } else if (!fs.existsSync(part)) fs.writeFileSync(part, '');
    if (received !== total) throw new Error('download incompleto');
    if (/^[a-f0-9]{64}$/.test(sha ?? '') && hash.digest('hex') !== sha) {
      fs.rmSync(part);
      throw new Fail('checksum');
    }
    fs.renameSync(part, f.target);
  }
}

export const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
