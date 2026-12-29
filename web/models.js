// Pagina dei modelli, e i pezzi che condivide con la configurazione iniziale: consiglio per il computer e avanzamento.
import { api, ask, gb, guard, h, icon, errorText } from '/ui.js';
import { play } from '/sound.js';
import { number, t } from '/i18n.js';

const RESERVE = 1e9; // spazio che il server lascia libero

/** Cosa c'è in questo computer: è la base dei consigli, quindi si vede. */
export const specs = ({ system: s }) => [s.chip, t('system.ram', { n: s.ram }), s.gpu && t('system.gpu', { name: s.gpu.name, n: s.gpu.vram }), t('models.free', { size: gb(s.free) })].filter(Boolean);

/** Motivo di un giudizio. Per l'addestramento cambiano le parole, non il calcolo. */
export function reason(fit, training = false) {
  const key = training && !['nvidia', 'old', 'cpu'].includes(fit.why) ? `train.${fit.level}` : `why.${fit.level}.${fit.why}`;
  return t(key, { have: number(fit.have ?? 0), need: number(fit.need ?? 0) });
}
/** Consiglio: tre pallini, quanti sono accesi dice quanto il modello è adatto. */
export const fitLine = (fit, { best = false, training = false } = {}) => h('p', { class: `fit ${fit.level}` },
  h('span', { class: 'level', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('b', {}, t(best ? 'fit.best' : `fit.${fit.level}`)), h('span', {}, reason(fit, training)));

/** Avanzamento di un'installazione, o null se non è in corso né in coda. */
export function progress({ install: d }, kind, id) {
  const a = d.active;
  if (a?.kind === kind && a.id === id) {
    const p = a.total ? a.received / a.total : 0;
    return { p, active: true, text: a.phase === 'download' ? t('install.download', { done: gb(a.received), total: gb(a.total) }) : t(`install.${a.phase}`) };
  }
  return d.queue.some((q) => q.kind === kind && q.id === id) ? { p: 0, active: false, text: t('queued') } : null;
}
export const failure = ({ install: d }, kind, id) => (d.error?.kind === kind && d.error.id === id ? errorText(d.error) : '');
export const stopInstall = (kind, id) => guard(() => { play('stop'); return api('POST', '/api/installs/stop', { kind, id }); });
export function installBar(status, kind, id) {
  const now = progress(status, kind, id);
  return now && h('div', { class: 'installing' },
    h('div', { class: 'bar', role: 'progressbar', 'aria-label': t('models.title'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(now.p * 100) }, h('i', { vars: { '--p': now.p } })),
    h('div', { class: 'row' }, h('span', {}, now.text), h('button', { class: 'btn', onclick: stopInstall(kind, id) }, t('pause'))));
}

/** Spazio che manca per scaricare, 0 se basta. */
export const lacking = (status, size) => Math.max(0, size + RESERVE - status.system.free);

/** Avvia il download; se il modello è sconsigliato per questo computer chiede prima conferma. Restituisce false se si rinuncia. */
export async function getModel(m) {
  if (m.fit.level === 'no' && !await ask(t('model.anyway'), reason(m.fit), t('model.anywayYes'), { danger: false })) return false;
  play('send');
  await api('POST', `/api/models/${m.id}`);
  return true;
}
const ORDER = { good: 0, slow: 1, no: 2 };
/** Prima quello consigliato, poi dai più adatti ai meno adatti. */
export const byFit = (models) => [...models].sort((a, b) => b.recommended - a.recommended || ORDER[a.fit.level] - ORDER[b.fit.level]);

const removeModel = guard(async (m) => {
  if (await ask(t('model.removeTitle', { name: m.name }), t('model.removeText'), t('model.removeYes'))) await api('DELETE', `/api/models/${m.id}`);
});
const useModel = guard(async (m) => { play('pick'); await api('PATCH', '/api/settings', { model: m.id }); });

function card(status, m) {
  const used = status.model === m.id, error = failure(status, 'model', m.id), short = lacking(status, m.missing), bar = installBar(status, 'model', m.id);
  return h('article', { class: `model${used ? ' used' : ''}` },
    h('header', {}, h('h2', {}, m.name), h('span', {}, m.by)),
    h('p', { class: 'about' }, t(`model.${m.id}`)),
    fitLine(m.fit, { best: m.recommended }),
    h('p', { class: 'tags' }, m.refs ? h('span', {}, t('tag.refs')) : null, m.training ? h('span', {}, t('tag.train')) : null, m.english ? h('span', {}, t('tag.english')) : null,
      h('a', { href: m.license.url, target: '_blank', rel: 'noreferrer' }, t('model.license', { name: m.license.name })), h('a', { href: m.page, target: '_blank', rel: 'noreferrer' }, t('model.page', { name: 'Hugging Face' }))),
    error ? h('p', { class: 'warn', role: 'alert' }, error) : null,
    bar ?? h('div', { class: 'row' }, m.installed
      ? [used ? h('b', { class: 'inuse' }, icon('check'), t('model.used')) : h('button', { class: 'btn main', onclick: () => useModel(m) }, t('model.use')),
        h('span', {}, gb(m.size)), h('button', { class: 'icon', title: t('model.remove'), 'aria-label': t('model.remove'), onclick: () => removeModel(m) }, icon('trash'))]
      : [h('button', { class: `btn${m.fit.level === 'no' ? '' : ' main'}`, disabled: !!short, onclick: guard(() => getModel(m)) }, icon('down'), t('model.get', { size: gb(m.missing) })),
        short ? h('span', {}, t('model.space', { size: gb(short) })) : null]));
}

export function modelsPage(status) {
  return h('div', { class: 'wall models' }, h('h1', {}, t('models.title')), h('p', { class: 'specs' }, specs(status).map((s) => h('span', {}, s))),
    h('div', { class: 'list' }, byFit(status.models).map((m) => card(status, m))), h('p', { class: 'hint' }, t('models.note')));
}
