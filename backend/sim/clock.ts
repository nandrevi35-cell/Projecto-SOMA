// Reloj de la simulación: mueve a la vez la hora de la app (Date) y la de Postgres (NOW()).
// Se importa ANTES que cualquier módulo de la app.
//
// - JS: Date se reemplaza por una subclase cuyo "ahora" lleva un desfase ajustable.
// - SQL: la base usa search_path = sim, pg_catalog, public, y sim.now() lee sim.clock. Las
//   columnas con DEFAULT now() quedaron ligadas a pg_catalog.now() al migrar (hora real), así
//   que solo cambia el "hoy" de las consultas, que es lo que decide vencimientos y avisos.
const RealDate = Date;
let offsetMs = 0;

class SimDate extends RealDate {
    constructor(...args: unknown[]) {
        if (args.length) super(...(args as [string]));
        else super(RealDate.now() + offsetMs);
    }
    static now(): number {
        return RealDate.now() + offsetMs;
    }
}
(globalThis as { Date: DateConstructor }).Date = SimDate as unknown as DateConstructor;

export function setJsClock(iso: string): void {
    offsetMs = new RealDate(iso).getTime() - RealDate.now();
}

export function nowIso(): string {
    return new Date().toISOString();
}

/** Hora de Ecuador (UTC-5 fijo) → instante UTC en ISO. */
export function ec(y: number, m: number, d: number, hh = 10, mm = 0): string {
    return new RealDate(RealDate.UTC(y, m - 1, d, hh + 5, mm)).toISOString();
}
