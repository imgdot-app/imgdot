/** Errore destinato a chi usa l'app: viaggia come codice, il testo lo sceglie l'interfaccia nella sua lingua. */
export class Fail extends Error {
  constructor(code, params = {}, status = 400) { super(code); Object.assign(this, { code, params, status }); }
  toJSON() { return { code: this.code, params: this.params }; }
}
export const need = (ok, code, status = 400, params = {}) => { if (!ok) throw new Fail(code, params, status); };
