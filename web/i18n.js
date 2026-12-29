// Lingue dell'interfaccia. Per aggiungerne una: un file in lang/ con le stesse voci di en.js e una riga qui.
import en from '/lang/en.js';

export const LANGUAGES = [['it', 'Italiano', 'Ciao'], ['en', 'English', 'Hello'], ['es', 'Español', 'Hola'], ['fr', 'Français', 'Salut'], ['de', 'Deutsch', 'Hallo']];
const known = (code) => LANGUAGES.some(([l]) => l === code);
let words = en, code = 'en', plural = new Intl.PluralRules('en');

export const language = () => code;
/** Vero finché chi usa l'app non ha scelto: la lingua è quella del computer. */
export const languageGuessed = () => !localStorage.getItem('language');
const guess = () => navigator.languages.map((l) => l.slice(0, 2)).find(known) ?? 'en';

/** Testo di una voce. {nome} si sostituisce con i valori; le voci con più forme scelgono in base a `n`. */
export function t(key, values = {}) {
  let text = words[key] ?? en[key];
  if (text === undefined) { console.error(`Testo mancante: ${key}`); return key; }
  if (typeof text === 'object' && !Array.isArray(text)) text = text[plural.select(values.n)] ?? text.other;
  return typeof text === 'string' ? text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '') : text;
}
export const number = (n, digits = 0) => n.toLocaleString(code, { maximumFractionDigits: digits });

/** Scrive i testi fissi della pagina: data-t per il contenuto, data-t-title e data-t-label per suggerimenti ed etichette. */
export function translatePage() {
  document.documentElement.lang = code;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-t-title]')) el.title = t(el.dataset.tTitle);
  for (const el of document.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', t(el.dataset.tLabel));
}

export async function setLanguage(next, { save = true } = {}) {
  if (!known(next)) next = 'en';
  words = next === 'en' ? en : (await import(`/lang/${next}.js`)).default;
  code = next;
  plural = new Intl.PluralRules(next);
  if (save) localStorage.setItem('language', next);
  translatePage();
  // Le finestre native traducono anche i loro menu.
  window.webkit?.messageHandlers?.language?.postMessage(next);
  window.chrome?.webview?.postMessage({ language: next });
}
await setLanguage(localStorage.getItem('language') ?? guess(), { save: false });
