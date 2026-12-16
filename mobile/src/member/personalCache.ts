import { type PersonalData } from "../components/PersonalView";
// Lo último que trajo «Mis grupos», para abrir «Mis finanzas» al instante.
let last: PersonalData | null = null;
export const setPersonalCache = (value: PersonalData | null) => {
  last = value;
};
export const getPersonalCache = () => last;
