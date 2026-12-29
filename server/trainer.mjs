import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { PLATFORM } from './packs.mjs';

export const MIN_IMAGES = 4;
export const MAX_IMAGES = 60;
const FIRST_MODEL = 'flux2-klein-4b'; // gli addestramenti creati prima che si potesse scegliere il modello
// Secondi per passo finché il computer non ne ha misurato uno: 30 su un M2 con 8 GB, il resto è una stima.
const PACE = { mac: { 'flux2-klein-4b': 30, 'z-image-turbo': 45 }, windows: { 'flux2-klein-4b': 2, 'z-image-turbo': 3 } };

const blocks = (paths, end) => paths.map((module_path) => ({ module_path, blocks: { start: 0, end }, rank: 16 }));
/** Impostazioni per mflux: nome del modello e strati da addestrare. */
const MFLUX = {
  'flux2-klein-4b': { model: 'flux2-klein-base-4b', targets: [
    ...blocks(['to_q', 'to_k', 'to_v', 'to_out', 'add_q_proj', 'add_k_proj', 'add_v_proj', 'to_add_out'].map((p) => `transformer_blocks.{block}.attn.${p}`), 5),
    ...blocks(['to_qkv_mlp_proj', 'to_out'].map((p) => `single_transformer_blocks.{block}.attn.${p}`), 20),
  ] },
  'z-image-turbo': { model: 'z-image', targets: blocks(['to_q', 'to_k', 'to_v', 'to_out.0'].map((p) => `layers.{block}.attention.${p}`), 30) },
};

/** Descrizione vista dal modello: la frase comune fa da richiamo, in addestramento e in creazione. */
export const withPhrase = (phrase, text) => (!text ? phrase : text.toLowerCase().includes(phrase.toLowerCase()) ? text : `${phrase}, ${text}`);

/** Addestramenti: uno per cartella in data/trainings, risultato in data/loras. Ne gira uno alla volta. */
export class Trainer {
  constructor({ dataDir, packs, store, onChange }) {
    Object.assign(this, { store, packs, onChange, active: null, child: null });
    this.dir = path.join(dataDir, 'trainings');
    this.lorasDir = path.join(dataDir, 'loras');
    fs.mkdirSync(this.dir, { recursive: true });
    fs.mkdirSync(this.lorasDir, { recursive: true });
    this.items = new Map();
    for (const id of fs.readdirSync(this.dir)) {
      try {
        const t = JSON.parse(fs.readFileSync(path.join(this.dir, id, 'training.json'), 'utf8'));
        // L'app è stata chiusa durante il lavoro: riprende dall'ultimo salvataggio.
        t.model ??= FIRST_MODEL;
        if (t.status === 'running') { t.status = 'paused'; t.stopping = false; }
        this.items.set(t.id, t);
      } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') console.error(`Addestramento illeggibile, ignorato: ${id} (${e.message})`);
      }
    }
  }

  /** Durata di un passo: quella misurata l'ultima volta con lo stesso modello, altrimenti una stima. */
  pace(model) { return [...this.items.values()].filter((t) => t.pace && t.model === model).sort((a, b) => b.updated - a.updated)[0]?.pace ?? PACE[PLATFORM][model]; }
  status() { return { active: this.active?.id ?? null, step: this.active?.step, total: this.active?.total }; }
  list() { return [...this.items.values()].sort((a, b) => b.created - a.created); }
  get(id) { return this.items.get(id); }
  loraFile(id) { return path.join(this.lorasDir, `${id}.safetensors`); }

  save(t) {
    t.updated = Date.now();
    const file = path.join(this.dir, t.id, 'training.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(t));
    fs.renameSync(`${file}.tmp`, file);
  }

  create(model) {
    const t = { id: randomUUID(), model, name: '', phrase: '', images: [], steps: 500, status: 'draft', step: 0, total: 0, created: Date.now() };
    this.items.set(t.id, t);
    this.save(t);
    return t;
  }

  start(t) {
    const run = path.join(this.dir, t.id, 'run');
    if (t.status === 'draft') {
      fs.rmSync(run, { recursive: true, force: true });
      fs.mkdirSync(path.join(run, 'data'), { recursive: true });
      t.images.forEach((im, i) => {
        const src = this.store.imageFile(im.id), name = String(i + 1).padStart(3, '0');
        fs.copyFileSync(src.path, path.join(run, 'data', `${name}.${src.ext}`));
        fs.writeFileSync(path.join(run, 'data', `${name}.txt`), withPhrase(t.phrase, im.caption));
      });
      const epochs = Math.max(1, Math.round(t.steps / t.images.length));
      t.total = epochs * t.images.length;
      fs.writeFileSync(path.join(run, 'train.json'), JSON.stringify(this.recipe(t, run, epochs)));
    }
    Object.assign(t, { status: 'running', stopping: false, error: null });
    this.active = t;
    this.save(t);

    const [bin, script] = this.packs.command();
    // Processo separato: se l'app si chiude ha il tempo di salvare prima di uscire.
    const child = spawn(bin, [script, run, this.loraFile(t.id)], { cwd: run, detached: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    // Finché addestra il computer non deve andare in stop da solo (su Windows ci pensa lo script).
    if (process.platform === 'darwin' && child.pid) spawn('/usr/bin/caffeinate', ['-i', '-w', String(child.pid)], { stdio: 'ignore' }).on('error', () => {});
    const log = [];
    let result = null, buffer = '', timed = 0;
    child.stdin.on('error', () => {});
    child.stderr.on('data', (d) => { log.push(d.toString()); log.splice(0, log.length - 40); });
    child.stdout.on('data', (d) => {
      const lines = (buffer += d).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        if (e.event === 'step') {
          t.step = e.step; t.total = e.total;
          // Il primo evento arriva prima di qualunque passo: non misura nulla.
          if (timed++) t.pace = t.pace ? t.pace * 0.8 + e.seconds * 0.2 : e.seconds;
          this.save(t);
          this.onChange(t);
        } else if (['paused', 'done', 'error'].includes(e.event)) result = e;
      }
    });
    child.on('error', (e) => log.push(e.message));
    child.on('close', () => {
      this.active = this.child = null;
      if (this.items.get(t.id) !== t) return; // eliminato nel frattempo
      t.stopping = false;
      if (result?.event === 'done' && fs.existsSync(this.loraFile(t.id))) {
        t.status = 'done';
        fs.rmSync(run, { recursive: true, force: true }); // salvataggi intermedi: centinaia di MB non più utili
      } else {
        t.status = 'paused';
        if (result?.event !== 'paused') {
          console.error('Addestramento interrotto:', result ?? '', '\n' + log.join('').slice(-3000));
          t.error = { code: 'trainingCrash', params: {} };
        } else if (result.low_memory) t.error = { code: 'trainingMemory', params: {} };
      }
      this.save(t);
      this.onChange(t);
    });
    this.onChange(t);
  }

  recipe(t, run, epochs) {
    if (PLATFORM === 'windows') return { family: t.model, base: this.packs.base(t.model), epochs, rank: 16, resolution: 512, learning_rate: 1e-4, seed: 42, save_every: 25 };
    const { model, targets } = MFLUX[t.model];
    return {
      model, model_path: this.packs.base(t.model), data: 'data/', seed: 42,
      steps: 40, guidance: 1, quantize: 4, max_resolution: 512, cache_limit_gb: 0.5, gradient_checkpointing: true,
      training_loop: { num_epochs: epochs, batch_size: 1, timestep_low: 0, timestep_high: 40 },
      optimizer: { name: 'AdamW', learning_rate: 1e-4 },
      checkpoint: { output_path: path.join(run, 'out'), save_frequency: 25 },
      lora_layers: { targets },
    };
  }

  /** Finisce il passo in corso, salva ed esce. */
  pause(t) {
    if (this.active !== t) return;
    t.stopping = true;
    this.child.stdin.end();
    this.onChange(t);
  }

  async remove(t) {
    this.items.delete(t.id);
    if (this.active === t) {
      const closed = new Promise((r) => { this.child.once('close', r); });
      this.child.kill('SIGKILL');
      await closed;
    }
    fs.rmSync(path.join(this.dir, t.id), { recursive: true, force: true });
    fs.rmSync(this.loraFile(t.id), { force: true });
    for (const im of t.images) fs.rmSync(this.store.imageFile(im.id)?.path ?? '', { force: true });
  }

  /** Chiusura dell'app: lo stdin si chiude e il processo salva da solo. */
  shutdown() { this.child?.stdin.end(); }
}
