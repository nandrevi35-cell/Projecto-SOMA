// Ensayo del cierre: el reloj de la app marca el 15 de diciembre de 2026 (solo Date).
const RealDate = Date;
const offset = new RealDate('2026-12-15T15:00:00Z').getTime() - RealDate.now();
class FakeDate extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + offset); }
  static now() { return RealDate.now() + offset; }
}
globalThis.Date = FakeDate;
