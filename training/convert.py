"""Converte un LoRA creato da mflux per stable-diffusion.cpp.
Uso: convert.py checkpoint.zip|lora.safetensors uscita.safetensors"""
import io, os, sys, zipfile
import mlx.core as mx
from lora_names import rename

def main(source, target):
    if source.endswith(".zip"):
        with zipfile.ZipFile(source) as z:
            name = next(n for n in z.namelist() if n.endswith("adapter.safetensors"))
            weights = mx.load(io.BytesIO(z.read(name)), format="safetensors")
    else:
        weights = mx.load(source)
    out = {rename(k): v.astype(mx.float16) for k, v in weights.items()}
    assert len(out) == len(weights), "nomi duplicati"
    tmp = target[: -len(".safetensors")] + ".parte.safetensors"
    mx.save_safetensors(tmp, out)
    os.replace(tmp, target)
    return len(out)


if __name__ == "__main__":
    main(*sys.argv[1:])
