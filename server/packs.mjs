// Componenti per l'addestramento, installabili dall'app: ambiente Python (uno per tutti) e pesi di partenza (uno per modello).
// Mac: mflux, sul chip Apple. Windows: PyTorch, su schede NVIDIA.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Fail } from './fail.mjs';

const windows = process.platform === 'win32';
export const PLATFORM = windows ? 'windows' : 'mac';

const UV = {
  mac: { url: 'https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-apple-darwin.tar.gz', size: 14761448, sha256: '9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1', bin: 'uv-aarch64-apple-darwin/uv' },
  windows: { url: 'https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-pc-windows-msvc.zip', size: 15809813, sha256: '4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f', bin: 'uv.exe' },
};
const ENV_SIZE = { mac: 1.2e9, windows: 7e9 };

// Si addestra sulla versione non distillata del modello; il risultato vale anche per quella veloce usata per creare.
export const BASES = {
  'flux2-klein-4b': {
    mac: { repo: 'mflux-community/flux-2-klein-base-4b-mflux-q4', revision: 'f69aa0b43285d0db24695ba68faabbdb1a0ad016', dir: 'base-q4', size: 4.62e9 },
    windows: { repo: 'black-forest-labs/FLUX.2-klein-base-4B', revision: 'a3b4f4849157f664bdbc776fd7453c2783562f4d', dir: 'flux2-klein-base-4b', size: 16e9 },
  },
  'z-image-turbo': {
    mac: { repo: 'mflux-community/z-image-base-mflux-q4', revision: '087eaf40738482a1a99394ce1b490ab12738c1f6', dir: 'z-image-base-q4', size: 5.9e9 },
    windows: { repo: 'Tongyi-MAI/Z-Image', revision: '04cc4abb7c5069926f75c9bfde9ef43d49423021', dir: 'z-image-base', size: 20.6e9 },
  },
};
// Dei repository servono solo le cartelle dei componenti, non le copie in un unico file né le immagini d'esempio.
const USEFUL = /^(transformer|text_encoder|tokenizer|vae|scheduler)\/|^(model_index|manifest)\.json$/;

export class Packs {
  constructor({ dir, scriptsDir, fake }) { Object.assign(this, { dir, scriptsDir, fake }); }

  python() { return path.join(this.dir, 'env', ...(windows ? ['Scripts', 'python.exe'] : ['bin', 'python'])); }
  half() { return path.join(this.dir, 'env.incompleto'); } // c'è finché l'ambiente non è completo
  envReady() { return fs.existsSync(this.python()) && !fs.existsSync(this.half()); }
  base(model) { const b = BASES[model]?.[PLATFORM]; return b && path.join(this.dir, b.dir); }

  supports(model) { return !!BASES[model]?.[PLATFORM]; }
  ready(model) { return !!this.fake || (this.supports(model) && this.envReady() && fs.existsSync(this.base(model))); }
  size(model) { return this.ready(model) || !this.supports(model) ? 0 : (this.envReady() ? 0 : ENV_SIZE[PLATFORM]) + (fs.existsSync(this.base(model)) ? 0 : BASES[model][PLATFORM].size); }
  command() { return this.fake ? [process.execPath, this.fake] : [this.python(), path.join(this.scriptsDir, windows ? 'train_cuda.py' : 'train.py')]; }

  /** Descrizione dell'installazione per Downloads. */
  install(model) {
    const base = BASES[model][PLATFORM], uv = UV[PLATFORM], needEnv = !this.envReady();
    const archive = path.join(this.dir, path.basename(uv.url)), fresh = `${this.base(model)}.incompleto`;
    return {
      extra: needEnv ? ENV_SIZE[PLATFORM] : 0,
      files: async (signal) => [
        ...(needEnv && !fs.existsSync(archive) ? [{ ...uv, target: archive }] : []),
        ...(fs.existsSync(this.base(model)) ? [] : await this.listing(base, fresh, signal)),
      ],
      after: async (phase, signal) => {
        if (!fs.existsSync(this.base(model))) fs.renameSync(fresh, this.base(model));
        if (needEnv) { phase('env'); await this.buildEnv(archive, uv.bin, signal); }
      },
    };
  }

  /** File di un repository a una revisione fissa, con dimensioni e impronte. */
  async listing({ repo, revision }, into, signal) {
    const res = await fetch(`https://huggingface.co/api/models/${repo}/tree/${revision}?recursive=true`, { signal });
    if (!res.ok) throw new Fail('http', { status: res.status });
    return (await res.json()).filter((f) => f.type === 'file' && USEFUL.test(f.path) && !f.path.includes('..'))
      .map((f) => ({ url: `https://huggingface.co/${repo}/resolve/${revision}/${f.path}`, target: path.join(into, ...f.path.split('/')), size: f.lfs?.size ?? f.size, sha256: f.lfs?.oid }))
      .filter((f) => !fs.existsSync(f.target));
  }

  /** Python e librerie in una cartella propria dell'app: non tocca nulla di ciò che è già installato sul computer. */
  async buildEnv(archive, bin, signal) {
    const tools = path.join(this.dir, 'uv'), env = { ...process.env, UV_CACHE_DIR: path.join(this.dir, 'uv-cache'), UV_PYTHON_INSTALL_DIR: path.join(this.dir, 'python'), UV_PYTHON_PREFERENCE: 'only-managed', UV_NO_CONFIG: '1' };
    fs.mkdirSync(tools, { recursive: true });
    fs.writeFileSync(this.half(), '');
    const run = (file, args) => new Promise((resolve, reject) => {
      const child = spawn(file, args, { env, signal, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let log = '';
      child.stderr.on('data', (d) => { log = (log + d).slice(-3000); });
      child.on('error', reject);
      child.on('close', (code) => { if (code === 0) return resolve(); console.error(`${path.basename(file)} ${args[0]}: ${code}\n${log}`); reject(new Fail('env')); });
    });
    // `tar` di Windows, a differenza di altri che può precedere nel PATH, apre anche gli archivi zip.
    await run(windows ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar', ['-xf', archive, '-C', tools]);
    const uv = path.join(tools, ...bin.split('/'));
    await run(uv, ['venv', '--clear', '--python', '3.12', path.join(this.dir, 'env')]);
    await run(uv, ['pip', 'install', '--python', this.python(), '-r', path.join(this.scriptsDir, `requirements-${PLATFORM}.txt`), ...(windows ? ['--index-strategy', 'unsafe-best-match'] : [])]);
    for (const f of [archive, tools, env.UV_CACHE_DIR]) fs.rmSync(f, { recursive: true, force: true });
    fs.rmSync(this.half());
  }

  /** Toglie i pesi di partenza di un modello; l'ambiente se ne va con l'ultimo. */
  remove(model) {
    for (const d of [this.base(model), `${this.base(model)}.incompleto`]) fs.rmSync(d, { recursive: true, force: true });
    if (Object.keys(BASES).some((m) => fs.existsSync(this.base(m)))) return;
    for (const d of ['env', 'python', 'uv', 'uv-cache']) fs.rmSync(path.join(this.dir, d), { recursive: true, force: true });
    fs.rmSync(this.half(), { force: true });
  }
}
