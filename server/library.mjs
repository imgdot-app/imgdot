import fs from 'node:fs';
import path from 'node:path';
import { fit, recommend } from './system.mjs';

/** I modelli del catalogo visti da questo computer: quali ci sono, quali convengono, quanto pesano. */
export class Library {
  constructor(dir, { files, models }) {
    Object.assign(this, { dir, files, models, sys: null });
    fs.mkdirSync(dir, { recursive: true });
  }

  get(id) { return this.models.find((m) => m.id === id); }
  file(key) { return path.join(this.dir, this.files[key].file); }
  present(key) { return fs.existsSync(this.file(key)); }
  /** `tae` è facoltativo: senza, l'app resta pronta e LiveGen usa un'anteprima più semplice. */
  installed(id) { return Object.entries(this.get(id)?.files ?? { no: 0 }).every(([role, key]) => role === 'tae' || (key && this.present(key))); }
  missing(id) { return Object.values(this.get(id).files).filter((key) => !this.present(key)); }
  paths(id) { return Object.fromEntries(Object.entries(this.get(id).files).filter(([, key]) => this.present(key)).map(([role, key]) => [role, this.file(key)])); }

  /** Ciò che resta da scaricare per un modello, pronto per Downloads. */
  wanted(id) {
    return this.missing(id).filter((key) => this.files[key].url).map((key) => ({ ...this.files[key], target: this.file(key) }));
  }

  /** Toglie i file di un modello, tranne quelli che servono a un altro già installato. */
  remove(id) {
    const kept = new Set(this.models.filter((m) => m.id !== id && this.installed(m.id)).flatMap((m) => Object.values(m.files)));
    for (const key of Object.values(this.get(id).files)) {
      if (kept.has(key)) continue;
      fs.rmSync(this.file(key), { force: true });
      fs.rmSync(`${this.file(key)}.part`, { force: true });
    }
  }

  list() {
    const size = (keys) => keys.reduce((n, key) => n + (this.files[key].size ?? 0), 0);
    const all = this.models.map((m) => ({
      id: m.id, name: m.name, by: m.by, license: m.license, page: m.page, steps: m.steps, refs: m.refs, english: !!m.english, sizes: m.sizes,
      installed: this.installed(m.id), size: size(Object.values(m.files)), missing: size(this.missing(m.id)),
      fit: fit(m.needs, this.sys), trainable: !!m.training,
    }));
    const best = recommend(all);
    return all.map((m) => ({ ...m, recommended: m.id === best }));
  }
}
