import type { TextInputProps } from "react-native";

/**
 * Campos de acceso (cédula, contraseña, códigos, PIN) sin el autocompletado de Android: así el
 * Administrador de contraseñas de Google no ofrece guardar la contraseña de SOMA (decisión del
 * usuario 2026-12-16). En la app se entra con huella o PIN; guardar la contraseña en otro lado no
 * hace falta y la expone. `importantForAutofill="no"` saca el campo del servicio de autocompletado
 * y `autoComplete="off"` quita la pista de «contraseña» que lo despierta.
 */
export const NO_AUTOFILL: Pick<TextInputProps, "importantForAutofill" | "autoComplete" | "textContentType"> = {
  importantForAutofill: "no",
  autoComplete: "off",
  textContentType: "none",
};
