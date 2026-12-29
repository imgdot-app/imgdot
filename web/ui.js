// Strumenti comuni alle pagine dell'interfaccia.
import { play } from '/sound.js';
import { number, t } from '/i18n.js';

export const $ = (s) => document.querySelector(s);
/** Crea elementi senza innerHTML: i testi dell'utente non diventano mai markup. */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', `#i-${name}`);
  s.setAttribute('aria-hidden', 'true');
  s.append(u);
  return s;
}

/** Il server manda un codice, il testo si sceglie qui. Le vecchie conversazioni hanno ancora il testo già scritto. */
export const errorText = (e) => (typeof e === 'string' ? e : t(`error.${e.code}`, { ...e.params, ...(e.params?.need && e.code === 'disk' && { need: gb(e.params.need) }) }));

export async function api(method, path, body) {
  const raw = body instanceof Blob;
  let res;
  try {
    res = await fetch(path, { method, headers: body && !raw ? { 'content-type': 'application/json' } : {}, body: raw ? body : body && JSON.stringify(body) });
  } catch { throw new Error(t('error.offline')); }
  const data = await res.json();
  if (!res.ok) throw new Error(errorText(data.error));
  return data;
}
let toastTimer;
export function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3200);
}
export const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { play('error'); toast(e.message); } };

/** Domanda di conferma; `danger` per le azioni che non si possono annullare. */
export function ask(title, text, action, { danger = true } = {}) {
  const d = $('#confirm');
  return new Promise((resolve) => {
    d.replaceChildren(h('h2', { id: 'confirm-title' }, title), h('p', {}, text),
      h('div', {}, h('button', { class: 'btn', onclick: () => d.close() }, t('cancel')), h('button', { class: `btn ${danger ? 'danger' : 'main'}`, onclick: () => d.close('ok') }, action)));
    d.returnValue = '';
    d.addEventListener('close', () => { const ok = d.returnValue === 'ok'; if (ok && danger) play('trash'); resolve(ok); }, { once: true });
    d.showModal();
  });
}

export const hours = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export const secs = (ms) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
export const gb = (n) => (n < 1e9 ? `${number(Math.max(1, Math.round(n / 1e6)))} MB` : `${number(n / 1e9, 1)} GB`);
