// Lo último que trajo «Mis grupos» (el mismo GET personal), para abrir «Mis finanzas» al instante.
let last: unknown = null;
export const setPersonalCache = (value: unknown) => {
  last = value;
};
export const getPersonalCache = () => last;
