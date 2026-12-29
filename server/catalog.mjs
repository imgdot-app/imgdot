// Catalogo dei modelli. Aggiungerne uno significa aggiungere qui i suoi file e la sua scheda: il resto dell'app si adegua.
// Entrano solo modelli scaricabili senza account e con una licenza che ne permette l'uso a chiunque.
import fs from 'node:fs';

const hf = (repo, file) => ({ page: `https://huggingface.co/${repo}`, url: `https://huggingface.co/${repo}/resolve/main/${file}` });

/** File scaricabili. Due modelli possono condividerne uno: si scarica una volta sola. */
export const FILES = {
  'flux2-klein-4b': { file: 'flux-2-klein-4b-Q4_K_M.gguf', size: 2604311104, sha256: '0b25d143c8469b342bc5af3bce92b783bf6b0636d285f7b2f75e38af63af9a15', ...hf('unsloth/FLUX.2-klein-4B-GGUF', 'flux-2-klein-4b-Q4_K_M.gguf') },
  'qwen3-4b': { file: 'Qwen3-4B-Q4_K_M.gguf', size: 2497281312, sha256: 'f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a', ...hf('unsloth/Qwen3-4B-GGUF', 'Qwen3-4B-Q4_K_M.gguf') },
  'flux2-vae': { file: 'flux2-vae.safetensors', size: 336213556, sha256: 'd64f3a68e1cc4f9f4e29b6e0da38a0204fe9a49f2d4053f0ec1fa1ca02f9c4b5', ...hf('Comfy-Org/flux2-dev', 'split_files/vae/flux2-vae.safetensors') },
  taef2: { file: 'taef2.safetensors', size: 10723524, sha256: '701d31c0ecbef3b609fe236e2e3a65ffb17f3a94237acdd771e8ea3194df557a', ...hf('madebyollin/taef2', 'taef2.safetensors') },

  'z-image-turbo': { file: 'z-image-turbo-Q4_K_M.gguf', size: 3850130496, sha256: '4ab6bceb1f0b82c9e725f123848018eac662a6fc1d467c019e13e701afb7b55c', ...hf('unsloth/Z-Image-Turbo-GGUF', 'z-image-turbo-Q4_K_M.gguf') },
  'flux1-vae': { file: 'flux1-vae.safetensors', size: 335304388, sha256: 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38', ...hf('Comfy-Org/z_image_turbo', 'split_files/vae/ae.safetensors') },
  taef1: { file: 'taef1.safetensors', size: 9848636, sha256: '47a6c2bff850da04b267cab70fe3553fef57255eb9a8e76852baa0a87850e54d', ...hf('madebyollin/taef1', 'diffusion_pytorch_model.safetensors') },

  'dreamshaper-8': { file: 'DreamShaper_8_pruned.safetensors', size: 2132625894, sha256: '879db523c30d3b9017143d56705015e15a2cb5628762c11d086fed9538abd7fd', ...hf('Lykon/DreamShaper', 'DreamShaper_8_pruned.safetensors') },
  taesd: { file: 'taesd.safetensors', size: 9793292, sha256: 'db169d69145ec4ff064e49d99c95fa05d3eb04ee453de35824a6d0f325513549', ...hf('madebyollin/taesd', 'diffusion_pytorch_model.safetensors') },

  'sdxl-base': { file: 'sd_xl_base_1.0.safetensors', size: 6938078334, sha256: '31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b', ...hf('stabilityai/stable-diffusion-xl-base-1.0', 'sd_xl_base_1.0.safetensors') },
  'sdxl-vae': { file: 'sdxl-vae-fp16-fix.safetensors', size: 334641162, sha256: '235745af8d86bf4a4c1b5b4f529868b37019a10f7c0b2e79ad0abca3a22bc6e1', ...hf('madebyollin/sdxl-vae-fp16-fix', 'sdxl_vae.safetensors') },
  taesdxl: { file: 'taesdxl.safetensors', size: 9793292, sha256: 'ff4824aca94dd6111e0340fa749347fb74101060d9712cb5ef1ca8f1cf17502f', ...hf('madebyollin/taesdxl', 'diffusion_pytorch_model.safetensors') },

  'ernie-image-turbo': { file: 'ernie-image-turbo-Q4_K_M.gguf', size: 5019124416, sha256: 'ed3e035b631da47b0469b314dcce0afc3618fc9386f1af3d3e28710181e21d93', ...hf('unsloth/ERNIE-Image-Turbo-GGUF', 'ernie-image-turbo-Q4_K_M.gguf') },
  'ministral-3b': { file: 'Ministral-3-3B-Instruct-2512-Q4_K_M.gguf', size: 2146497824, sha256: 'fd46fc371ff0509bfa8657ac956b7de8534d7d9baaa4947975c0648c3aa397f4', ...hf('unsloth/Ministral-3-3B-Instruct-2512-GGUF', 'Ministral-3-3B-Instruct-2512-Q4_K_M.gguf') },
};

const APACHE = { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' };
const WIDE = { fast: 512, standard: 768, high: 1024 };
const NEGATIVE = 'blurry, low quality, jpeg artifacts, watermark, text, deformed, bad anatomy';

/**
 * needs: memoria in GB. `mac` è quella unica del Mac, `vram` quella della scheda grafica su Windows.
 *   Sotto `min` il modello è sconsigliato, da `good` in su va bene, in mezzo funziona ma è lento.
 * files: `diffusion` + `llm` oppure `model` (tutto in un file), più `vae`. `tae` serve solo a LiveGen ed è facoltativo.
 */
export const MODELS = [
  {
    id: 'flux2-klein-4b', name: 'FLUX.2 klein 4B', by: 'Black Forest Labs', license: APACHE, page: 'https://huggingface.co/black-forest-labs/FLUX.2-klein-4B',
    files: { diffusion: 'flux2-klein-4b', llm: 'qwen3-4b', vae: 'flux2-vae', tae: 'taef2' },
    steps: 4, cfg: 1, refs: 3, sizes: WIDE,
    needs: { mac: { min: 8, good: 8 }, vram: { min: 4, good: 6 } },
    training: { mac: { min: 8, good: 16 }, vram: { min: 8, good: 12 } },
  },
  {
    id: 'z-image-turbo', name: 'Z-Image Turbo', by: 'Tongyi-MAI', license: APACHE, page: 'https://huggingface.co/Tongyi-MAI/Z-Image-Turbo',
    files: { diffusion: 'z-image-turbo', llm: 'qwen3-4b', vae: 'flux1-vae', tae: 'taef1' },
    steps: 8, cfg: 1, refs: 0, sizes: WIDE,
    needs: { mac: { min: 8, good: 16 }, vram: { min: 4, good: 8 } },
    training: { mac: { min: 16, good: 24 }, vram: { min: 12, good: 16 } },
  },
  {
    id: 'dreamshaper-8', name: 'DreamShaper 8', by: 'Lykon', license: { name: 'CreativeML OpenRAIL-M', url: 'https://huggingface.co/spaces/CompVis/stable-diffusion-license' }, page: 'https://huggingface.co/Lykon/DreamShaper',
    files: { model: 'dreamshaper-8', tae: 'taesd' },
    steps: 24, cfg: 7, method: 'dpm++2m', scheduler: 'karras', negative: NEGATIVE, refs: 0, english: true, sizes: { fast: 512, standard: 640, high: 768 },
    needs: { mac: { min: 8, good: 8 }, vram: { min: 2, good: 4 }, cpu: true },
  },
  {
    id: 'sdxl-base', name: 'Stable Diffusion XL', by: 'Stability AI', license: { name: 'OpenRAIL++-M', url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md' }, page: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0',
    files: { model: 'sdxl-base', vae: 'sdxl-vae', tae: 'taesdxl' },
    steps: 26, cfg: 6, method: 'dpm++2m', scheduler: 'karras', negative: NEGATIVE, refs: 0, english: true, sizes: { fast: 768, standard: 896, high: 1024 },
    needs: { mac: { min: 12, good: 16 }, vram: { min: 6, good: 8 } },
  },
  {
    id: 'ernie-image-turbo', name: 'ERNIE-Image Turbo', by: 'Baidu', license: APACHE, page: 'https://huggingface.co/baidu/ERNIE-Image-Turbo',
    files: { diffusion: 'ernie-image-turbo', llm: 'ministral-3b', vae: 'flux2-vae', tae: 'taef2' },
    steps: 8, cfg: 1, refs: 0, sizes: WIDE,
    needs: { mac: { min: 12, good: 24 }, vram: { min: 6, good: 10 } },
  },
];
export const DEFAULT_MODEL = MODELS[0].id; // anche il modello di ciò che è stato creato prima che si potesse scegliere

/**
 * Varianti personali, mai pubblicate: catalog.local.json accanto ai dati può aggiungere file e sostituire quelli di un modello.
 * { "files": { "mio-testo": { "file": "nome.gguf" } }, "models": { "flux2-klein-4b": { "llm": "mio-testo" } } }
 */
export function loadCatalog(localFile) {
  let local = {};
  try { local = JSON.parse(fs.readFileSync(localFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error(`catalog.local.json ignorato: ${e.message}`); }
  return {
    files: { ...FILES, ...local.files },
    models: MODELS.map((m) => ({ ...m, files: { ...m.files, ...local.models?.[m.id] } })),
  };
}
