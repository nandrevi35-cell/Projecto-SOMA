/**
 * Se agrega al user agent de la WebView de gestión para que la web sepa que está dentro de la
 * app (oculta, por ejemplo, el aviso «Instala SOMA»). El socio ya no usa WebView: su panel es
 * nativo (src/app/socio).
 */
export function appUserAgent(version: string) {
  return `SomaApp/${/^\d+\.\d+\.\d+$/.test(version) ? version : "0.0.0"}`;
}
