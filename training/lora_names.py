"""Nomi dei pesi di un LoRA come li cerca stable-diffusion.cpp. Senza questa conversione il motore ne ignora oltre metà."""
import re

RULES = [
    # FLUX.2: i blocchi singoli hanno proiezioni fuse, con i nomi del modello originale
    (r"^transformer\.single_transformer_blocks\.(\d+)\.attn\.to_qkv_mlp_proj\.", r"diffusion_model.single_blocks.\1.linear1."),
    (r"^transformer\.single_transformer_blocks\.(\d+)\.attn\.to_out\.", r"diffusion_model.single_blocks.\1.linear2."),
    (r"^(transformer\.transformer_blocks\.\d+\.attn\.to_out)\.(?!0\.)", r"\1.0."),
    # Z-Image
    (r"^transformer\.(layers\.\d+\.)", r"diffusion_model.\1"),
]


def rename(key):
    for pattern, to in RULES:
        key, n = re.subn(pattern, to, key)
        if n:
            break
    return key
