import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env, windows = process.platform === 'win32';

/** Cartella personale dell'utente, dove finiscono modelli, immagini e addestramenti. */
function userDir() {
  if (windows) return path.join(env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'imgDOT');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'imgDOT');
  return path.join(env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share'), 'imgdot');
}

// Chi lavora sui sorgenti e ha già una cartella data/ nel progetto continua a usare quella.
const home = env.IMGDOT_HOME ?? (fs.existsSync(path.join(root, 'data')) ? root : userDir());
const exe = (name) => (windows ? `${name}.exe` : name);

export const config = {
  root, home,
  port: Number(env.IMGDOT_PORT ?? 4188),
  webDir: path.join(root, 'web'),
  dataDir: env.IMGDOT_DATA ?? path.join(home, 'data'),
  modelsDir: env.IMGDOT_MODELS ?? path.join(home, 'models'),
  trainingDir: env.IMGDOT_TRAINING ?? path.join(home, 'training'),
  scriptsDir: path.join(root, 'training'),
  enginePath: env.IMGDOT_ENGINE ?? path.join(root, 'engine', exe('sd-server')),
  // Windows: versione che usa solo il processore, per i computer senza una scheda grafica adatta.
  engineCpuPath: windows && !env.IMGDOT_ENGINE ? path.join(root, 'engine-cpu', exe('sd-server')) : null,
  fakeTrainer: env.IMGDOT_TRAINER ?? null, // solo per le prove
  // Il motore occupa diversi GB: dopo questo tempo di inattività viene chiuso.
  engineIdleMs: Number(env.IMGDOT_IDLE_MS ?? 5 * 60_000),
};
