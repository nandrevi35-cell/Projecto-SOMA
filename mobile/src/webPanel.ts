/**
 * Se agrega al user agent de la WebView de gestión para que la web sepa que está dentro de la
 * app (oculta, por ejemplo, el aviso «Instala SOMA»). El socio ya no usa WebView: su panel es
 * nativo (src/app/socio).
 */
export function appUserAgent(version: string) {
  return `SomaApp/${/^\d+\.\d+\.\d+$/.test(version) ? version : "0.0.0"}`;
}

/**
 * Estilo que se inyecta en la WebView de gestión antes de que cargue la página, para que se
 * comporte como pantalla de app y no como sitio: sin el destello gris al tocar, sin el menú de
 * «copiar» al mantener presionado (sí dentro de los campos), sin el rebote ni el brillo al llegar
 * al final, sin barras de desplazamiento y con el tamaño de letra de la web (Android lo agranda
 * con la letra del sistema y descuadraba las tablas). Solo actúa en el origen de SOMA.
 */
export function appFeelScript(origin: string) {
  const css = [
    "html{-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%;text-size-adjust:100%;overscroll-behavior:none}",
    "body{overscroll-behavior:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}",
    "input,textarea,select,[contenteditable],[contenteditable] *{-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}",
    "*{scrollbar-width:none}*::-webkit-scrollbar{display:none;width:0;height:0}",
  ].join("");
  return `(function(){
  if (location.origin !== ${JSON.stringify(origin)} || window.__somaFeel) return;
  window.__somaFeel = true;
  var style = document.createElement('style');
  style.setAttribute('data-soma-app', '');
  style.textContent = ${JSON.stringify(css)};
  (document.head || document.documentElement).appendChild(style);
})();true;`;
}
