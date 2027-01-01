<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
    <img src="brand/logo-light.svg" alt="imgDOT" width="320">
  </picture>
</p>

<h3 align="center">Create and edit images with AI on your own computer</h3>

<p align="center">No account, no subscription. Once a model is installed, it works offline.</p>

<p align="center">
  <a href="https://github.com/imgdot-app/imgdot/releases/latest"><b>⬇ Download for Mac or Windows</b></a> · <a href="#install">How to install</a> · <a href="README.it.md">Italiano</a>
</p>

<p align="center">
  <img src="docs/images/home-en.png" alt="imgDOT home screen: a prompt box with model, format and quality" width="900">
</p>

## Why imgDOT

- **Several models, one app.** Install, switch and remove them from the app.
- **Advice for your computer.** imgDOT checks your memory and graphics card and tells you which models suit it, before you download anything.
- **Training.** Teach a model your own style from a handful of images. They never leave your computer.
- **Five languages.** English, Italian, Spanish, French and German.

## Get started

1. **Download** imgDOT and open it.
2. **Pick a model.** The app tells you which ones suit your computer.
3. **Describe the image** you have in mind.

<p align="center">
  <img src="docs/images/models-en.png" alt="Models page: each model with its size, licence and whether it suits your computer" width="900">
</p>

## Models

| Model | Good at | Edits images | Trainable | Download | License |
| --- | --- | --- | --- | --- | --- |
| FLUX.2 klein 4B | A bit of everything | Yes | Yes | 5.4 GB | Apache 2.0 |
| Z-Image Turbo | Realistic photos, lettering | No | Yes | 6.7 GB | Apache 2.0 |
| DreamShaper 8 | Illustration, light on memory | No | No | 2.1 GB | CreativeML OpenRAIL-M |
| Stable Diffusion XL | Many artistic styles | No | No | 7.3 GB | OpenRAIL++-M |
| ERNIE-Image Turbo | Layouts, posters | No | No | 7.5 GB | Apache 2.0 |

So far only FLUX.2 klein has been measured on real hardware (Apple M2, 8 GB). The requirements shown for the others are estimates.

## Requirements

| | Mac | Windows |
| --- | --- | --- |
| System | macOS 26 or later, Apple Silicon | Windows 10 or 11, 64-bit |
| Memory | 8 GB or more | 8 GB or more; a graphics card with Vulkan is strongly recommended |
| Training | Included | NVIDIA graphics card |

## Install

> The Windows version is a preview: installing, opening and setting up the app have been checked on Windows, but creating images hasn't been tried on a real PC yet. If something doesn't work, please [open an issue](https://github.com/imgdot-app/imgdot/issues).

Get the latest version from the [Releases page](https://github.com/imgdot-app/imgdot/releases).

The packages are not signed with a paid developer certificate, so your system asks for confirmation the first time:

- **Mac**: drag imgDOT to Applications and open it. When macOS blocks it, go to System Settings → Privacy & Security and choose *Open Anyway*.
- **Windows**: if SmartScreen appears, choose *More info* → *Run anyway*.

## Your files

Images, models and trainings are kept in `~/Library/Application Support/imgDOT` on Mac and `%LOCALAPPDATA%\imgDOT` on Windows.
imgDOT goes online only to download what you choose to install, from Hugging Face, GitHub and the Python package indexes.

## Feedback

imgDOT is young: if you try it, [tell us how it went](https://github.com/imgdot-app/imgdot/issues/new/choose), especially on Windows. Your computer's model and memory help a lot.

## Run from source

You need [Node.js](https://nodejs.org) 20.11 or later.

```sh
node scripts/fetch.mjs   # downloads the image engine
npm start                # then open http://127.0.0.1:4188
npm test
```

`npm run build:mac` creates the Mac app and `windows/build.ps1` the Windows one. Developer notes, in Italian, are in [docs/SVILUPPO.md](docs/SVILUPPO.md).

## License

The code is released under the [MIT license](LICENSE). Models and bundled components have [their own](THIRD-PARTY.md).
