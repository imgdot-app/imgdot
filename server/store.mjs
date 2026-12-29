import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const ID = /^[a-f0-9-]{36}$/;
export const isId = (v) => typeof v === 'string' && ID.test(v);

const SIGNATURES = [
  ['png', 'image/png', (b) => b.readUInt32BE(0) === 0x89504e47],
  ['jpg', 'image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8],
  ['webp', 'image/webp', (b) => b.toString('latin1', 8, 12) === 'WEBP'],
];

/** Conversazioni in JSON (una per file) e immagini come file separati. */
export class Store {
  constructor(dir) {
    this.chatsDir = path.join(dir, 'chats');
    this.imagesDir = path.join(dir, 'images');
    fs.mkdirSync(this.chatsDir, { recursive: true });
    fs.mkdirSync(this.imagesDir, { recursive: true });
    this.chats = new Map();
    for (const f of fs.readdirSync(this.chatsDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const chat = JSON.parse(fs.readFileSync(path.join(this.chatsDir, f), 'utf8'));
        // Un lavoro rimasto a metà alla chiusura non può più riprendere.
        let dirty = false;
        for (const m of chat.messages) {
          if (m.status === 'queued' || m.status === 'running') {
            m.status = 'cancelled';
            dirty = true;
          }
        }
        this.chats.set(chat.id, chat);
        if (dirty) this.save(chat);
      } catch (e) {
        console.error(`Conversazione illeggibile, ignorata: ${f} (${e.message})`);
      }
    }
  }

  save(chat) {
    const file = path.join(this.chatsDir, `${chat.id}.json`);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(chat));
    fs.renameSync(`${file}.tmp`, file);
  }

  list() {
    return [...this.chats.values()]
      .sort((a, b) => b.updated - a.updated)
      .map(({ id, title, updated, trainingId }) => ({ id, title, updated, trainingId }));
  }

  get(id) { return this.chats.get(id); }

  create(title, trainingId) {
    const now = Date.now();
    const chat = { id: randomUUID(), title, created: now, updated: now, messages: [], ...(trainingId && { trainingId }) };
    this.chats.set(chat.id, chat);
    return chat;
  }

  remove(id) {
    const chat = this.chats.get(id);
    if (!chat) return false;
    this.chats.delete(id);
    fs.rmSync(path.join(this.chatsDir, `${id}.json`), { force: true });
    // Un'immagine può essere riferimento in un'altra conversazione: in quel caso resta.
    const used = new Set([...this.chats.values()].flatMap(imagesOf));
    for (const img of imagesOf(chat)) {
      if (!used.has(img)) {
        const f = this.imageFile(img);
        if (f) fs.rmSync(f.path, { force: true });
      }
    }
    return true;
  }

  saveImage(buffer) {
    const kind = buffer.length > 12 && SIGNATURES.find(([, , test]) => test(buffer));
    if (!kind) return null;
    const id = randomUUID();
    fs.writeFileSync(path.join(this.imagesDir, `${id}.${kind[0]}`), buffer);
    return id;
  }

  imageFile(id) {
    if (!isId(id)) return null;
    for (const [ext, mime] of SIGNATURES) {
      const p = path.join(this.imagesDir, `${id}.${ext}`);
      if (fs.existsSync(p)) return { path: p, mime, ext };
    }
    return null;
  }

  gallery() {
    return [...this.chats.values()]
      .flatMap((c) => c.messages
        .filter((m) => m.role === 'assistant')
        .flatMap((m) => m.images.map((i) => ({ ...i, chatId: c.id, trainingId: c.trainingId, model: m.params.model, prompt: m.prompt, created: m.created }))))
      .sort((a, b) => b.created - a.created);
  }
}

const imagesOf = (chat) => chat.messages.flatMap((m) => [
  ...(m.refs ?? []),
  ...(m.images ?? []).map((i) => i.id),
]);
