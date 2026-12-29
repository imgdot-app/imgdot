"""Addestra un LoRA per FLUX.2 klein o Z-Image su un Mac con poca memoria, sopra mflux. Lo avvia server/trainer.mjs.

Uso: train.py cartella-di-lavoro lora-finale.safetensors   (la cartella contiene train.json e data/)

- Dopo aver codificato immagini e descrizioni libera lettore del testo e VAE, che non servono più.
- Emette una riga JSON per evento su stdout.
- Quando stdin si chiude (pausa, o app chiusa) finisce il passo in corso, salva ed esce.
- Se la cartella contiene un salvataggio valido riparte da lì.
"""
import fcntl, gc, glob, json, os, re, shutil, signal, subprocess, sys, threading, time, zipfile

os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")  # tutto in locale, senza rete
run, target = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
MAX_SWAP_GB = float(os.environ.get("IMGDOT_MAX_SWAP_GB", 6))  # crescita massima della memoria di scambio
MIN_DISK_GB = 2.5
stop = threading.Event()


def say(event, **data):
    try:
        print(json.dumps({"event": event, **data}), flush=True)
    except OSError:  # l'app è stata chiusa: si continua fino al salvataggio
        sys.stdout = open(os.devnull, "w")


def watch_stdin():
    while os.read(0, 1024):
        pass
    stop.set()


threading.Thread(target=watch_stdin, daemon=True).start()
signal.signal(signal.SIGTERM, lambda *_: stop.set())

# Un solo addestramento per volta: se uno precedente sta ancora salvando, si aspetta.
lock = open(os.path.join(run, "..", "..", ".lock"), "w")
fcntl.flock(lock, fcntl.LOCK_EX)
if stop.is_set():
    say("paused"); sys.exit(0)

import mlx.core as mx
from mflux.models.common.training.dataset.iterator import Iterator
from mflux.models.common.training.runner import TrainingRunner
from mflux.models.common.training.state.training_state import TrainingState
from mflux.models.common.training.trainer import TrainingTrainer
from mflux.models.flux2.training_adapter.flux2_base_training_adapter import Flux2BaseTrainingAdapter
from mflux.models.z_image.model.z_image_transformer.attention import ZImageAttention
from mflux.models.z_image.training_adapter.z_image_training_adapter import ZImageTrainingAdapter
from mflux.utils.exceptions import StopTrainingException

import convert


def swap():
    out = subprocess.run(["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True).stdout
    return float(re.search(r"used = ([\d.,]+)M", out)[1].replace(",", ".")) / 1024


def checkpoints():
    """Salvataggi integri, dal più recente. Uno interrotto a metà scrittura viene ignorato."""
    for path in sorted(glob.glob(os.path.join(run, "out", "checkpoints", "*.zip")), reverse=True):
        try:
            with zipfile.ZipFile(path) as z:
                if z.testzip() is None:
                    yield path
        except (zipfile.BadZipFile, OSError):
            pass


swap0 = swap()
last = time.time()
low_memory = False


def release(self, spec):
    global last
    whole = self.model()
    whole.text_encoder = whole.vae = None
    gc.collect(); mx.clear_cache()
    last = time.time()
    return True


def freeze(self):
    self.transformer().freeze()
    if isinstance(self, ZImageTrainingAdapter):  # la versione fusa dell'attenzione non ha gradiente
        ZImageAttention.set_fused(self.transformer(), False)


for adapter in (Flux2BaseTrainingAdapter, ZImageTrainingAdapter):
    adapter.release_text_encoder = release
    adapter.freeze_base = freeze

advance = Iterator.__next__


def next_batch(self):
    """Chiamato tra un passo e l'altro: è il punto in cui fermarsi senza perdere lavoro."""
    global last, low_memory
    now, total = time.time(), self.total_number_of_steps()
    grown = swap() - swap0
    say("step", step=self.num_iterations, total=total, seconds=round(now - last, 1),
        peak_gb=round(mx.get_peak_memory() / 1e9, 2), swap_gb=round(grown, 2))
    last = now
    low_memory = grown > MAX_SWAP_GB or shutil.disk_usage(run).free / 1e9 < MIN_DISK_GB
    if self.num_iterations < total and (stop.is_set() or low_memory):
        raise StopTrainingException("pausa")
    return advance(self)


Iterator.__next__ = next_batch
save = TrainingState.save


def save_and_prune(self, adapter, spec):
    global last
    started = time.time()
    save(self, adapter, spec)
    for old in sorted(glob.glob(os.path.join(run, "out", "checkpoints", "*.zip")))[:-2]:
        os.remove(old)
    last += time.time() - started  # il salvataggio non conta nella durata del passo


TrainingState.save = save_and_prune

try:
    resume = next(checkpoints(), None)
    say("loading", resumed=bool(resume))
    if not resume:
        shutil.rmtree(os.path.join(run, "out"), ignore_errors=True)
    try:
        TrainingRunner.train(config_path=None if resume else os.path.join(run, "train.json"), resume_path=resume)
    except StopTrainingException:
        say("paused", low_memory=low_memory)
        sys.exit(0)
    convert.main(next(checkpoints()), target)
    say("done")
except Exception as error:
    say("error", type=type(error).__name__, message=str(error)[:300])
    raise
