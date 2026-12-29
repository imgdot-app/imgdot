// Prima configurazione: lingua, primo modello, installazione. Non ha una grafica sua: è la trama della finestra
// che saluta, si raccoglie nella sfera e la riempie mentre il modello si scarica.
import { api, gb, guard, h, icon } from '/ui.js';
import { LANGUAGES, language, languageGuessed, setLanguage, t } from '/i18n.js';
import { byFit, failure, fitLine, getModel, lacking, progress, specs, stopInstall } from '/models.js';
import { globe, greeting } from '/scenes.js';
import { play } from '/sound.js';

const STEPS = ['language', 'model', 'install'];

export class Setup {
  /** `status()` restituisce lo stato del server; `leave(entered)` porta alla home. */
  constructor({ field, view, status, leave }) { Object.assign(this, { field, view, status, leave, step: 'language', chosen: null, level: 0 }); }

  open() {
    const s = this.status(), busy = s.install.active ?? s.install.queue[0];
    // App chiusa durante l'installazione: si torna lì.
    this.chosen = busy?.kind === 'model' ? busy.id : null;
    this.go(this.chosen ? 'install' : 'language', false);
  }

  go(step, heard = true) {
    this.step = step;
    if (step === 'model') this.chosen ??= this.preferred();
    if (heard) {
      if (step !== 'install') play(step === 'ready' ? 'ready' : 'step'); // l'avvio del download ha già il suo suono
      const b = document.activeElement?.getBoundingClientRect();
      this.field.pulse(b?.width && b.width < 600 ? b.left + b.width / 2 : innerWidth / 2, b?.width && b.width < 600 ? b.top + b.height / 2 : innerHeight / 2);
    }
    this.scene();
    this.render(true);
  }

  preferred() { const { model, models } = this.status(); return model ?? models.find((m) => m.recommended)?.id ?? null; }
  model() { return this.status().models.find((m) => m.id === this.chosen); }

  /** La trama saluta in tutte le lingue finché non se ne sceglie una. */
  scene() {
    if (this.step === 'language') {
      const mine = LANGUAGES.find(([l]) => l === language()), rest = LANGUAGES.filter((l) => l !== mine);
      if (languageGuessed()) this.field.compose([mine, ...rest].map(([, , word]) => greeting(word)), { seconds: 4.4 });
      else this.field.compose([greeting(mine[2])], { hold: true });
    } else if (this.step === 'model') this.field.compose([]);
    else if (!this.sphere) this.field.compose([globe(() => this.fill())], { hold: true });
    this.sphere = ['install', 'ready'].includes(this.step);
  }

  /** Livello della sfera: insegue l'avanzamento con calma, senza scatti. */
  fill() {
    const now = performance.now(), dt = Math.min(0.2, (now - (this.filledAt ?? now)) / 1000);
    this.filledAt = now;
    const to = this.step === 'ready' ? 1 : this.p ?? 0;
    this.level += (to - this.level) * Math.min(1, dt * 1.6);
    return this.level;
  }

  /** Nuovo stato dal server. */
  update() {
    if (this.step === 'ready') return;
    if (this.step === 'install') {
      if (this.model()?.installed) return this.go('ready');
      this.progress();
    } else if (this.step === 'model' && this.view.querySelector('.specs')) this.render(false);
  }

  async done() {
    play('enter');
    this.field.pulse(innerWidth / 2, innerHeight / 2);
    if (this.model()?.installed) await api('PATCH', '/api/settings', { model: this.chosen });
    await this.exit();
  }
  async exit() { this.sphere = false; await api('PATCH', '/api/settings', { onboarded: true, language: language() }); this.leave(); }

  render(fresh) {
    const at = STEPS.indexOf(this.step), focus = fresh ? null : document.activeElement?.value;
    const page = h('div', { class: `setup-page at-${this.step}${fresh ? ' fresh' : ''}` },
      h('div', { class: 'setup-stage', 'aria-hidden': 'true' }),
      h('div', { class: 'setup-body' }, this[`${this.step}View`](),
        at < 0 ? null : h('ol', { class: 'path', 'aria-label': t('setup.step', { i: at + 1, n: STEPS.length }) }, STEPS.map((_, i) => h('li', { class: i < at ? 'past' : i === at ? 'now' : '' })))));
    this.view.replaceChildren(page);
    if (this.step === 'install') this.progress();
    if (focus) page.querySelector(`input[value="${focus}"]`)?.focus();
    else if (fresh) page.querySelector('.btn.main:not(:disabled), input:checked')?.focus({ preventScroll: true });
  }

  languageView() {
    const pick = async (code) => { await setLanguage(code); play('pick'); this.scene(); this.render(false); };
    return [h('h1', {}, t('setup.welcome')), h('p', { class: 'lead' }, t('setup.welcomeText')),
      h('fieldset', { class: 'tongues' }, h('legend', {}, t('setup.language')), LANGUAGES.map(([code, name]) => h('label', { lang: code },
        h('input', { type: 'radio', name: 'language', value: code, checked: code === language(), onchange: () => pick(code) }), name))),
      h('div', { class: 'row' }, h('button', { class: 'btn main big', onclick: async () => { await setLanguage(language()); this.go('model'); } }, t('next')))];
  }

  modelView() {
    const s = this.status(), m = this.model(), short = m && !m.installed ? lacking(s, m.missing) : 0;
    const next = guard(async () => {
      if (m.installed) return this.go('ready');
      const from = document.activeElement;
      if (await getModel(m)) { from?.focus(); this.p = 0; this.go('install'); }
    });
    return [h('h1', {}, t('setup.model')), h('p', { class: 'lead' }, t('setup.modelText')), h('p', { class: 'specs' }, specs(s).map((x) => h('span', {}, x))),
      h('div', { class: 'choices', role: 'radiogroup', 'aria-label': t('setup.model') }, byFit(s.models).map((x, i) => h('label', { class: 'choice', vars: { '--n': i } },
        h('input', { type: 'radio', name: 'model', value: x.id, checked: x.id === this.chosen, onchange: () => { this.chosen = x.id; play('pick'); this.render(false); } }),
        h('span', { class: 'top' }, h('b', {}, x.name), h('span', {}, x.installed ? t('model.installed') : gb(x.missing))),
        h('span', { class: 'words' }, t(`model.${x.id}`)), fitLine(x.fit, { best: x.recommended })))),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => this.go('language') }, t('back')),
        short ? h('span', { class: 'warn' }, t('model.space', { size: gb(short) })) : h('button', { class: 'quiet', onclick: () => this.exit() }, t('setup.skip')),
        h('button', { class: 'btn main big', disabled: !m || !!short, onclick: next }, !m || m.installed ? t('next') : [icon('down'), t('model.get', { size: gb(m.missing) })]))];
  }

  installView() {
    return [h('p', { class: 'percent', role: 'status' }), h('h1', {}, t('setup.installing', { name: this.model().name })), h('p', { class: 'lead' }, t('setup.installingText')),
      h('p', { class: 'now' }), h('div', { class: 'row' })];
  }
  /** Solo i numeri cambiano: la pagina non si ridisegna a ogni pacchetto. */
  progress() {
    const s = this.status(), now = progress(s, 'model', this.chosen), error = failure(s, 'model', this.chosen), $ = (q) => this.view.querySelector(q);
    if (!$('.percent')) return;
    if (now?.active && now.p) this.p = now.p;
    $('.percent').textContent = `${Math.floor((this.p ?? 0) * 100)}%`;
    const line = $('.now');
    line.textContent = error || (now ? now.text : t('install.resume'));
    line.classList.toggle('warn', !!error);
    const state = now ? 'on' : error ? 'failed' : 'off', row = $('.setup-body .row');
    if (row.dataset.state === state) return;
    row.dataset.state = state;
    row.replaceChildren(now
      ? h('button', { class: 'btn', onclick: stopInstall('model', this.chosen) }, icon('pause'), t('pause'))
      : h('button', { class: 'btn', onclick: () => this.go('model') }, t('back')),
    now ? h('button', { class: 'btn main big', onclick: () => { play('enter'); this.field.pulse(innerWidth / 2, innerHeight / 2); this.exit(); } }, t('setup.later'))
      : h('button', { class: 'btn main big', onclick: guard(() => getModel(this.model())) }, t(error ? 'retry' : 'next')));
  }

  readyView() {
    return [h('h1', {}, t('setup.ready')), h('p', { class: 'lead' }, t('setup.readyText', { name: this.model().name })),
      h('div', { class: 'row' }, h('button', { class: 'btn main big', onclick: guard(() => this.done()) }, t('setup.start')))];
  }
}
