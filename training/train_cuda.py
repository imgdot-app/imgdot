"""Addestra un LoRA per FLUX.2 klein o Z-Image su una scheda NVIDIA, sopra PyTorch e diffusers. Lo avvia server/trainer.mjs.

Uso: train_cuda.py cartella-di-lavoro lora-finale.safetensors   (la cartella contiene train.json e data/)

Stesso protocollo di train.py: una riga JSON per evento su stdout; quando stdin si chiude finisce il passo, salva ed esce;
se trova un salvataggio riparte da lì. Il modello è caricato a 4 bit, così basta una scheda da 8 GB.
"""
import gc, glob, json, os, random, shutil, sys, threading, time

os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TRANSFORMERS_OFFLINE="1")  # tutto in locale, senza rete
run, target = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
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

if os.name == "nt":
    import ctypes, msvcrt
    # Un solo addestramento per volta: se uno precedente sta ancora salvando, si aspetta.
    lock = open(os.path.join(run, "..", "..", ".lock"), "a+")
    while True:
        try:
            lock.seek(0); msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1); break
        except OSError:
            time.sleep(0.5)
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)  # niente sospensione finché si addestra
if stop.is_set():
    say("paused"); sys.exit(0)

import torch
from peft import LoraConfig
from peft.utils import get_peft_model_state_dict, set_peft_model_state_dict
from PIL import Image, ImageOps
from safetensors.torch import save_file

from lora_names import rename

cfg = json.load(open(os.path.join(run, "train.json"), encoding="utf8"))
device = "cuda" if torch.cuda.is_available() else "cpu"
half = torch.bfloat16
CHECKPOINT = os.path.join(run, "out", "checkpoint.pt")


def quantized(transformers=False):
    """Pesi a 4 bit. Sul processore, usato solo per le prove, restano interi."""
    if device != "cuda":
        return {}
    if transformers:
        from transformers import BitsAndBytesConfig
    else:
        from diffusers import BitsAndBytesConfig
    return {"quantization_config": BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=half)}


def free():
    gc.collect()
    if device == "cuda":
        torch.cuda.empty_cache()


def to(x, *where):
    return [to(v, *where) for v in x] if isinstance(x, (list, tuple)) else x.to(*where)


class Flux2:
    name = "Flux2"
    layers = ["to_k", "to_q", "to_v", "to_out.0", "to_qkv_mlp_proj", "add_q_proj", "add_k_proj", "add_v_proj", "to_add_out"]

    def __init__(self):
        from diffusers import AutoencoderKLFlux2, Flux2KleinPipeline, Flux2Transformer2DModel
        self.Pipeline, self.VAE, self.Transformer = Flux2KleinPipeline, AutoencoderKLFlux2, Flux2Transformer2DModel

    def targets(self, transformer):
        return self.layers + [f"single_transformer_blocks.{i}.attn.to_out" for i in range(len(transformer.single_transformer_blocks))]

    def encode_text(self, pipe, text):
        embeds, ids = pipe.encode_prompt(prompt=text, max_sequence_length=512)
        return [embeds, ids]

    def encode_image(self, vae, pixels):
        x = self.Pipeline._patchify_latents(vae.encode(pixels).latent_dist.mode())
        mean = vae.bn.running_mean.view(1, -1, 1, 1).to(x)
        std = torch.sqrt(vae.bn.running_var.view(1, -1, 1, 1) + vae.config.batch_norm_eps).to(x)
        return (x - mean) / std

    def predict(self, transformer, noisy, sigma, text):
        embeds, ids = text
        packed, places = self.Pipeline._pack_latents(noisy), self.Pipeline._prepare_latent_ids(noisy).to(noisy.device)
        guidance = torch.ones(1, device=noisy.device) if transformer.config.guidance_embeds else None
        out = transformer(hidden_states=packed.to(half), timestep=sigma.view(1), guidance=guidance, encoder_hidden_states=embeds.to(half),
                          txt_ids=ids, img_ids=places, return_dict=False)[0]
        return self.Pipeline._unpack_latents_with_ids(out[:, : packed.size(1)], places)


class ZImage:
    name = "ZImage"

    def __init__(self):
        from diffusers import AutoencoderKL, ZImagePipeline, ZImageTransformer2DModel
        self.Pipeline, self.VAE, self.Transformer = ZImagePipeline, AutoencoderKL, ZImageTransformer2DModel

    def targets(self, transformer):
        return ["to_k", "to_q", "to_v", "to_out.0"]

    def encode_text(self, pipe, text):
        return pipe.encode_prompt(prompt=text, do_classifier_free_guidance=False, max_sequence_length=512)[0]

    def encode_image(self, vae, pixels):
        return (vae.encode(pixels).latent_dist.mode() - vae.config.shift_factor) * vae.config.scaling_factor

    def predict(self, transformer, noisy, sigma, text):
        out = transformer(list(noisy.to(half).unsqueeze(2).unbind(0)), (1 - sigma).view(1), [t.to(half) for t in text], return_dict=False)[0]
        return -torch.stack(out).squeeze(2)  # Z-Image predice con il segno opposto


family = {"flux2-klein-4b": Flux2, "z-image-turbo": ZImage}[cfg["family"]]()


def pixels(path):
    """Immagine ridotta all'area scelta, con lati multipli di 16 e valori fra -1 e 1."""
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    k = min(1, cfg["resolution"] / (im.width * im.height) ** 0.5)
    w, h = (max(16, round(v * k / 16) * 16) for v in im.size)
    im = ImageOps.fit(im, (w, h), Image.LANCZOS)
    data = torch.frombuffer(bytearray(im.tobytes()), dtype=torch.uint8).view(h, w, 3)
    return (data.permute(2, 0, 1).float() / 127.5 - 1).unsqueeze(0)


def dataset():
    """Immagini e descrizioni già codificate. Lettore del testo e VAE si caricano uno alla volta e poi non servono più."""
    cache = os.path.join(run, "dataset.pt")
    if os.path.exists(cache):
        return torch.load(cache, map_location="cpu", weights_only=True)
    texts = sorted(glob.glob(os.path.join(run, "data", "*.txt")))
    with torch.no_grad():
        from transformers import AutoModel, AutoModelForCausalLM  # noqa: F401
        pipe = family.Pipeline.from_pretrained(cfg["base"], transformer=None, vae=None, text_encoder=None)
        index = json.load(open(os.path.join(cfg["base"], "model_index.json"), encoding="utf8"))["text_encoder"][1]
        reader = getattr(__import__("transformers"), index)
        pipe.text_encoder = reader.from_pretrained(cfg["base"], subfolder="text_encoder", dtype=half, **quantized(transformers=True))
        if device != "cuda":
            pipe.text_encoder.to(device)
        written = [to(family.encode_text(pipe, open(t, encoding="utf8").read()), "cpu") for t in texts]
        del pipe; free()
        vae = family.VAE.from_pretrained(cfg["base"], subfolder="vae", torch_dtype=torch.float32).to(device)
        images = [next(f for f in glob.glob(t[:-4] + ".*") if not f.endswith(".txt")) for t in texts]
        seen = [family.encode_image(vae, pixels(f).to(device)).cpu() for f in images]
        del vae; free()
    items = [{"image": i, "text": t} for i, t in zip(seen, written)]
    torch.save(items, cache + ".tmp"); os.replace(cache + ".tmp", cache)
    return items


def lora(transformer):
    return get_peft_model_state_dict(transformer)


def train():
    items = dataset()
    torch.manual_seed(cfg["seed"])
    transformer = family.Transformer.from_pretrained(cfg["base"], subfolder="transformer", torch_dtype=half, **quantized())
    if device != "cuda":
        transformer.to(device)
    transformer.requires_grad_(False)
    transformer.enable_gradient_checkpointing()
    transformer.add_adapter(LoraConfig(r=cfg["rank"], lora_alpha=cfg["rank"], init_lora_weights="gaussian", target_modules=family.targets(transformer)))
    weights = [p for p in transformer.parameters() if p.requires_grad]
    for p in weights:
        p.data = p.data.float()  # a mezza precisione gli aggiornamenti più piccoli andrebbero persi
    optimizer = torch.optim.AdamW(weights, lr=cfg["learning_rate"], weight_decay=1e-4)
    transformer.train()

    total, step = cfg["epochs"] * len(items), 0
    if os.path.exists(CHECKPOINT):
        saved = torch.load(CHECKPOINT, map_location="cpu", weights_only=True)
        set_peft_model_state_dict(transformer, saved["lora"])
        optimizer.load_state_dict(saved["optimizer"])
        step = saved["step"]

    def save():
        os.makedirs(os.path.dirname(CHECKPOINT), exist_ok=True)
        torch.save({"step": step, "lora": to_cpu(lora(transformer)), "optimizer": optimizer.state_dict()}, CHECKPOINT + ".tmp")
        os.replace(CHECKPOINT + ".tmp", CHECKPOINT)

    say("step", step=step, total=total, seconds=0)
    while step < total:
        low = shutil.disk_usage(run).free / 1e9 < MIN_DISK_GB
        if stop.is_set() or low:
            save(); say("paused", low_memory=low); return
        started = time.time()
        # Ordine e rumore dipendono solo dal numero del passo: riprendere dà lo stesso risultato di non essersi mai fermati.
        order = list(range(len(items)))
        random.Random(cfg["seed"] + step // len(items)).shuffle(order)
        item = items[order[step % len(items)]]
        dice = torch.Generator().manual_seed(cfg["seed"] * 100003 + step)
        clean = item["image"].to(device)
        noise = torch.randn(clean.shape, generator=dice).to(device)
        sigma = torch.sigmoid(torch.randn(1, generator=dice)).to(device)
        with torch.autocast(device, dtype=half):
            guess = family.predict(transformer, (1 - sigma) * clean + sigma * noise, sigma, to(item["text"], device))
        loss = torch.nn.functional.mse_loss(guess.float(), noise - clean)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(weights, 1.0)
        optimizer.step(); optimizer.zero_grad(set_to_none=True)
        step += 1
        say("step", step=step, total=total, seconds=round(time.time() - started, 2), loss=round(loss.item(), 4))
        if step % cfg["save_every"] == 0 and step < total:
            save()

    out = {rename(f"transformer.{k}"): v.half().contiguous() for k, v in to_cpu(lora(transformer)).items()}
    tmp = target[: -len(".safetensors")] + ".parte.safetensors"
    save_file(out, tmp); os.replace(tmp, target)
    say("done")


def to_cpu(state):
    return {k: v.detach().cpu() for k, v in state.items()}


try:
    say("loading", resumed=os.path.exists(CHECKPOINT))
    train()
except Exception as error:
    say("error", type=type(error).__name__, message=str(error)[:300])
    raise
