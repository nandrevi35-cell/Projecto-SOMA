// «Mis finanzas» de un mes: la misma petición y la misma copia la usan «Mis grupos» (que la
// precarga con el mes en curso) y la pantalla de finanzas, así que al entrar ya está.
export const personalRequest = (month: string) => ({ path: `personal?month=${month}`, key: `personal-${month}` });
