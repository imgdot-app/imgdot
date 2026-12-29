// Addestramento finto con gli stessi eventi di training/train.py: per provare l'app senza modelli.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [run, target] = process.argv.slice(2);
const state = path.join(run, 'fake.json');
const config = JSON.parse(fs.readFileSync(path.join(run, 'train.json'), 'utf8'));
const total = (config.epochs ?? config.training_loop.num_epochs) * fs.readdirSync(path.join(run, 'data')).filter((f) => f.endsWith('.txt')).length;
const say = (event, data) => console.log(JSON.stringify({ event, ...data }));
const caption = fs.readFileSync(path.join(run, 'data/001.txt'), 'utf8');
let stop = false, step = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : 0;
process.stdin.resume().on('end', () => { stop = true; });
const ms = Number(process.env.FAKE_STEP_MS ?? 40);
for (;; step++) {
  say('step', { step, total, seconds: ms / 1000 });
  if (step >= total) break;
  if (stop) { fs.writeFileSync(state, String(step)); say('paused', { low_memory: false }); process.exit(0); }
  if (caption.startsWith('CRASH')) process.exit(1);
  await sleep(ms);
}
fs.writeFileSync(target, 'lora');
say('done');
process.exit(0);
