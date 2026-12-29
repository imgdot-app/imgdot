// Cosa c'è dentro questo computer, e quindi quali modelli conviene scaricare.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const GIB = 2 ** 30;

/** Schede grafiche di Windows con la loro memoria vera: il registro la riporta giusta anche oltre i 4 GB. */
const WINDOWS_GPU = `Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue |
  Select-Object DriverDesc, @{ n='Memory'; e={ [int64]$_.'HardwareInformation.qwMemorySize' } } | ConvertTo-Json -Compress`;

const run = (file, args) => new Promise((resolve) => { execFile(file, args, { windowsHide: true, timeout: 15000 }, (e, out) => resolve(e ? '' : out)); });

/** La scheda con più memoria fra quelle trovate. */
export function pickGpu(json) {
  let list;
  try { list = [JSON.parse(json)].flat(); } catch { return null; }
  const best = list.filter((g) => g?.DriverDesc && g.Memory > 0).sort((a, b) => b.Memory - a.Memory)[0];
  return best ? { name: best.DriverDesc, vram: Math.round(best.Memory / GIB), nvidia: /nvidia|geforce|quadro|\brtx\b/i.test(best.DriverDesc) } : null;
}

export async function detect() {
  const mac = process.platform === 'darwin';
  const sys = { os: mac ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux', chip: os.cpus()[0]?.model.replace(/\((R|TM)\)|CPU|@.*$/gi, '').replace(/\s+/g, ' ').trim() ?? '', ram: Math.round(os.totalmem() / GIB), gpu: null };
  if (sys.os === 'windows') sys.gpu = pickGpu(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_GPU]));
  if (mac && process.arch !== 'arm64') sys.old = true; // il motore usa il chip grafico dei Mac Apple Silicon
  return sys;
}

/** Spazio libero, anche se la cartella non esiste ancora. */
export function freeSpace(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (fs.existsSync(d)) { const { bavail, bsize } = fs.statfsSync(d); return bavail * bsize; }
    if (d === path.dirname(d)) return 0;
  }
}

/**
 * Giudizio su un modello: `good` va bene, `slow` funziona ma con pazienza, `no` meglio non scaricarlo.
 * `why` dice il motivo, con quanta memoria c'è (have) e quanta ne servirebbe (need): l'ideale se è lento, il minimo se è sconsigliato.
 */
export function fit(needs, sys, { nvidia = false } = {}) {
  if (sys.old) return { level: 'no', why: 'old' };
  if (sys.os === 'mac') {
    const { min, good } = needs.mac, have = sys.ram;
    return have >= good ? { level: 'good', why: 'ram', have } : { level: have >= min ? 'slow' : 'no', why: 'ram', have, need: have >= min ? good : min };
  }
  const { min, good } = needs.vram, have = sys.gpu?.vram ?? 0;
  if (nvidia && !sys.gpu?.nvidia) return { level: 'no', why: 'nvidia' };
  if (have >= good) return { level: 'good', why: 'vram', have };
  if (have >= min) return { level: 'slow', why: 'vram', have, need: good };
  // Senza una scheda adatta lavora il processore: accettabile solo per i modelli piccoli.
  if (needs.cpu && sys.ram >= 8) return { level: 'slow', why: 'cpu' };
  return have ? { level: 'no', why: 'vram', have, need: min } : { level: 'no', why: 'cpu' };
}

/** Il primo del catalogo fra quelli che vanno bene; se nessuno va bene, il più leggero fra quelli possibili. */
export function recommend(models) {
  return (models.find((m) => m.fit.level === 'good') ?? models.filter((m) => m.fit.level === 'slow').sort((a, b) => a.size - b.size)[0])?.id ?? null;
}
