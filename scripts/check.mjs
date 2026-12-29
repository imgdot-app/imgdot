// Prova un pacchetto già pronto: il server deve partire da solo in una cartella vuota e il motore deve caricarsi.
//   node scripts/check.mjs <node del pacchetto> <cartella app del pacchetto>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const [node, app] = process.argv.slice(2).map((p) => path.resolve(p));
const exe = process.platform === 'win32' ? '.exe' : '';
for (const dir of ['engine', 'engine-cpu'].filter((d) => fs.existsSync(path.join(app, d)))) {
  const r = spawnSync(path.join(app, dir, `sd-server${exe}`), ['--help'], { encoding: 'utf8', timeout: 30000 });
  // Sulle macchine di GitHub non c'è una scheda grafica, quindi può mancare Vulkan: lì basta la versione per il processore.
  const excused = dir === 'engine' && exe && !fs.existsSync(path.join(process.env.SystemRoot, 'System32', 'vulkan-1.dll'));
  assert.ok(excused || /--listen-port/.test(r.stdout + r.stderr), `${dir}: il motore non parte (${r.status ?? r.error})`);
  console.log(`${dir}: ${excused ? 'non verificabile qui' : 'parte'}`);
}
const bad = fs.readdirSync(app, { recursive: true }).filter((f) => /(^|[\\/])(data|models|env|prova|catalog\.local\.json)([\\/]|$)|\.(gguf|safetensors)$/.test(f));
assert.deepEqual(bad, [], 'nel pacchetto ci sono dati personali o modelli');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'imgdot-pacchetto-'));
// Una porta libera: altrimenti potrebbe rispondere un altro server e la prova non varrebbe nulla.
const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const child = spawn(node, [path.join(app, 'server', 'server.mjs')], { env: { ...process.env, IMGDOT_HOME: home, IMGDOT_PORT: String(port), IMGDOT_PARENT: '1' }, stdio: ['pipe', 'inherit', 'inherit'] });
let status;
for (let i = 0; i < 60 && !status; i++) { await sleep(250); status = await fetch(`http://127.0.0.1:${port}/api/status`).then((r) => r.json(), () => null); }
assert.equal(child.exitCode, null, 'il server si è chiuso da solo');
assert.equal(status?.settings.onboarded, false, 'il server non risponde come a una prima apertura');
assert.ok(status.models.length >= 5);
console.log('server: risponde', status.system);
const closed = new Promise((r) => { child.on('close', r); });
child.stdin.end(); // la finestra si chiude: il server deve spegnersi con lei
assert.ok(await Promise.race([closed.then(() => true), sleep(8000, false)]), 'il server non si spegne con la finestra');
fs.rmSync(home, { recursive: true, force: true });
process.exit(0);
