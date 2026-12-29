# imgDOT: note per chi ci lavora

Il menu laterale si allarga trascinandone il bordo (220–420 px) e si riduce alle sole icone con il pulsante accanto al logo,
trascinandolo tutto a sinistra, con un doppio clic sul bordo o con ⌘B. La scelta resta salvata. Le barre di scorrimento di
sistema sono nascoste: `web/scroll.js` disegna al loro posto una barra a pallini, trascinabile, in ogni area che scorre.

Nel menu **Training** si addestra il modello su immagini proprie (LoRA), tutto in locale. Su un M2 con 8 GB un passo
dura 20-30 secondi. Finché addestra non si possono creare immagini: la memoria basta per una cosa alla volta.
Pausa e chiusura dell'app salvano al termine del passo in corso; c'è comunque un salvataggio ogni 25 passi.

I componenti per addestrare (ambiente Python e modello base) si installano dall'app; versioni in `training/requirements-*.txt`.
Su Mac si usa `train.py` (sopra mflux), su Windows con scheda NVIDIA `train_cuda.py` (sopra diffusers).

## Memoria e velocità

Su 8 GB i modelli non stanno in RAM insieme: ogni fase carica il suo e lo libera (picco di circa 3,2 GB). Due accorgimenti non toccano la qualità:

- `warm` in `server/engine.mjs` legge in parallelo il file che il motore sta per chiedere. Resta nella cache dei file, che macOS libera quando serve.
  Il modello che disegna va letto solo dopo che quello del testo ha finito: prima, la RAM è piena e la cache si perde.
- `tilesFor` in `server/server.mjs` sceglie i riquadri della decodifica finale: pochi e larghi quanto la foto. Quelli predefiniti da 256 px erano più
  lenti e alteravano i colori. Oltre `TILE_AREA` la memoria richiesta supera quella dei passi del modello.

## LiveGen

Il controllo sotto l'immagine in lavorazione apre la trama di pallini e mostra i quattro passi del modello. Non cambia l'immagine, solo cosa si vede.
I passi sono decodificati a piena risoluzione da `taef2` (`preview: 'tae'`, 10,7 MB, facoltativo), un decodificatore minuscolo che serve solo alle
anteprime: l'immagine finale usa sempre il VAE completo. Se il file manca, in Rapida si usa il VAE e nelle altre qualità l'anteprima minuscola del
motore (`previewMode` in `server/server.mjs`), perché lì il VAE a ogni passo chiederebbe da 5 a 8 GB. La modalità si decide all'invio: accendere
LiveGen a creazione iniziata mostra l'anteprima minuscola.

## Suoni

`web/sound.js` sintetizza tutti i suoni sul momento, senza file audio: `SOUNDS` li descrive uno per uno: timbro scuro da console
dei primi anni 2000, ma brevi e discreti. La partitura della splash screen è `SCORE` in `web/splash.js`, legata ai suoi tempi. Si disattivano
con l'altoparlante in basso nel menu; la scelta resta salvata.

## Struttura

| Percorso | Contenuto |
| --- | --- |
| `server/` | Backend Node senza dipendenze: API, coda, archivio, download, processo del motore |
| `server/catalog.mjs` | I modelli: file, impronte, impostazioni, requisiti. Per aggiungerne uno basta una voce qui |
| `server/system.mjs` | Legge memoria e scheda grafica e decide quali modelli consigliare |
| `web/` | Interfaccia; `dots.js` è la trama animata, `scenes.js` le scene, `onboarding.js` la configurazione iniziale |
| `web/lang/` | Testi, una lingua per file: la prova `lingue` controlla che non ne manchino |
| `training/` | Addestramento e conversione dei risultati per il motore |
| `macos/`, `windows/` | Finestre native e pacchetti |
| `scripts/` | `fetch.mjs` scarica motore e Node con impronte fisse, `check.mjs` prova un pacchetto finito |

I dati stanno nella cartella dell'utente (`server/config.mjs`), oppure nel progetto se contiene già `data/`.
Un file `catalog.local.json` nella radice può cambiare i file di un modello solo su questo computer: non va pubblicato.

## Requisiti dei modelli

Solo FLUX.2 klein 4B è stato misurato davvero, su un M2 con 8 GB. Le soglie degli altri modelli sono stime ricavate dal peso dei file.

## Grafica dell'installazione

`node brand/build-installer.mjs` ridisegna lo sfondo del DMG e le immagini dell'installatore Windows, con la trama e i colori dell'app.
`macos/dmg.swift` scrive la finestra del DMG senza passare dal Finder; `windows/setup.iss` richiede Inno Setup 6.7.
A ogni compilazione GitHub Actions allega le schermate vere dei due sistemi (`schermate-mac`, `schermate-windows`): vanno guardate prima di pubblicare.

## Pubblicare una versione

1. aggiorna `version` in `package.json`;
2. crea l'etichetta `v` seguita dalla versione: GitHub Actions prova il codice, crea i pacchetti e li allega a una bozza di release;
3. prova i pacchetti su un Mac e su un PC, poi pubblica la bozza.
