# imgDOT

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
    <img src="brand/logo-light.svg" alt="" width="320">
  </picture>
</p>

<h3 align="center">Crea e modifica immagini con l'intelligenza artificiale sul tuo computer</h3>

<p align="center">Niente account, niente abbonamento. Installato un modello, funziona anche senza Internet.</p>

<p align="center">
  <a href="https://github.com/imgdot-app/imgdot/releases/latest"><b>⬇ Scarica per Mac o Windows</b></a> · <a href="#installazione">Come si installa</a> · <a href="README.md">English</a>
</p>

<p align="center">
  <img src="docs/images/home-it.png" alt="Schermata iniziale di imgDOT: la casella della descrizione con modello, formato e qualità" width="900">
</p>

## Perché imgDOT

- **Più modelli, una sola app.** Si installano, si cambiano e si tolgono dall'app.
- **Consigli per il tuo computer.** imgDOT controlla memoria e scheda grafica e ti dice quali modelli vanno bene prima di scaricarli.
- **Training.** Insegna a un modello il tuo stile con poche immagini, che non lasciano mai il computer.
- **Cinque lingue.** Italiano, inglese, spagnolo, francese e tedesco.

## Per cominciare

1. **Scarica** imgDOT e aprilo.
2. **Scegli un modello.** L'app ti dice quali vanno bene per il tuo computer.
3. **Descrivi l'immagine** che hai in mente.

<p align="center">
  <img src="docs/images/models-it.png" alt="Pagina Modelli: ogni modello con peso, licenza e compatibilità con il tuo computer" width="900">
</p>

## Requisiti

| | Mac | Windows |
| --- | --- | --- |
| Sistema | macOS 26 o successivo, Apple Silicon | Windows 10 o 11 a 64 bit |
| Memoria | almeno 8 GB | almeno 8 GB; molto consigliata una scheda grafica con Vulkan |
| Training | incluso | scheda grafica NVIDIA |

Finora solo FLUX.2 klein 4B è stato misurato su un computer reale (Apple M2, 8 GB). I requisiti indicati per gli altri modelli sono stime.

## Installazione

> La versione Windows è un'anteprima: installazione, apertura e configurazione sono state controllate su Windows, ma nessuno ha ancora creato immagini su un vero PC. Se qualcosa non funziona, [segnalalo qui](https://github.com/imgdot-app/imgdot/issues).

Scarica l'ultima versione dalla [pagina Releases](https://github.com/imgdot-app/imgdot/releases). I pacchetti non sono firmati con un certificato a pagamento, quindi la prima volta il sistema chiede conferma:

- **Mac**: trascina imgDOT in Applicazioni e aprila. Quando macOS la blocca, vai in Impostazioni di Sistema → Privacy e sicurezza e scegli *Apri comunque*.
- **Windows**: se compare SmartScreen, scegli *Ulteriori informazioni* → *Esegui comunque*.

## I tuoi file

Immagini, modelli e addestramenti stanno in `~/Library/Application Support/imgDOT` su Mac e in `%LOCALAPPDATA%\imgDOT` su Windows.
imgDOT va in rete solo per scaricare ciò che scegli di installare, da Hugging Face, GitHub e dagli archivi dei pacchetti Python.

## Per chi sviluppa

Note tecniche in [docs/SVILUPPO.md](docs/SVILUPPO.md). Il codice ha [licenza MIT](LICENSE); modelli e componenti inclusi hanno [le loro](THIRD-PARTY.md).
