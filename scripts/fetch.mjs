// Scarica le parti già pronte: il motore (stable-diffusion.cpp) e, per i pacchetti, Node. Versioni e impronte sono fisse.
//   node scripts/fetch.mjs            motore per questo computer, in engine/
//   node scripts/fetch.mjs pacchetto  anche Node, in dist/node (e su Windows il motore per solo processore)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..'), windows = process.platform === 'win32';
const SD = 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1307-0a45f1e/sd-master-0a45f1e-bin-';
const NODE = 'https://nodejs.org/dist/v24.24.0/';
const PARTS = windows ? {
  engine: [`${SD}win-vulkan-x64.zip`, 'c5243240d92027d2b59e835e8e863d83bfad5494b2ba551707189767ef56b8f8'],
  'engine-cpu': [`${SD}win-cpu-x64.zip`, 'c607a9bff99c0c654561e666a26d95d266e559fca16b997b6eae28b244c137d8'],
  'dist/node': [`${NODE}node-v24.24.0-win-x64.zip`, '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'],
} : {
  engine: [`${SD}Darwin-macOS-26.7.3-arm64.zip`, '01c76ce533a1b1071a6e9c790de6a48f0cbdf254b19f039948e4b94caa6b3b11'],
  'dist/node': [`${NODE}node-v24.24.0-darwin-arm64.tar.gz`, 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'],
};
if (!windows && process.platform !== 'darwin') throw new Error('Motore già pronto solo per Mac e Windows: su altri sistemi va compilato da sorgente in engine/.');

for (const [into, [url, sha]] of Object.entries(PARTS)) {
  const dir = path.join(root, into);
  if (into !== 'engine' && !process.argv.includes('pacchetto')) continue;
  if (fs.existsSync(dir)) { console.log(`Già presente: ${into}`); continue; }
  console.log(`Scarico ${path.basename(url)}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== sha) throw new Error(`Impronta non valida: ${url}`);
  const archive = path.join(root, 'dist', path.basename(url)), temp = `${dir}.nuovo`;
  fs.mkdirSync(path.dirname(archive), { recursive: true });
  fs.mkdirSync(temp, { recursive: true });
  fs.writeFileSync(archive, data);
  // Il tar di Windows apre anche gli zip; quello di altri programmi nel PATH no.
  execFileSync(windows ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar', ['-xf', archive, '-C', temp]);
  const only = fs.readdirSync(temp);
  const inner = only.length === 1 && fs.statSync(path.join(temp, only[0])).isDirectory() ? path.join(temp, only[0]) : temp;
  fs.renameSync(inner, dir);
  fs.rmSync(temp, { recursive: true, force: true });
  fs.rmSync(archive);
}
