// Instalación de SOMA como app (PWA): qué instrucciones mostrar según el teléfono.
// Puro (sin window) para poder probarlo; el estado del navegador lo lee components/pwa.

export type InstallPlatform =
    | 'installed'      // ya se abrió como app instalada
    | 'prompt'         // el navegador ofrece instalar con un toque (Chrome/Edge en Android o computadora)
    | 'ios'            // iPhone/iPad: Compartir → "Agregar a pantalla de inicio"
    | 'android'        // Android sin oferta automática (otro navegador o ya instalada): menú ⋮ → Instalar
    | 'desktop';       // computadora sin oferta automática

// La app Android de SOMA abre la web en su WebView y se identifica con «SomaApp/<versión>»
// en el user agent: ahí no tiene sentido ofrecer instalar la web.
export function isSomaApp(userAgent: string): boolean {
    return /\bSomaApp\/\d/.test(userAgent);
}

export function isIosDevice(userAgent: string, maxTouchPoints = 0): boolean {
    if (/iphone|ipad|ipod/i.test(userAgent)) return true;
    // iPadOS se presenta como Mac de escritorio; se distingue porque tiene pantalla táctil.
    return /macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function installPlatform(opts: { userAgent: string; standalone: boolean; canPrompt: boolean; maxTouchPoints?: number }): InstallPlatform {
    if (opts.standalone) return 'installed';
    if (opts.canPrompt) return 'prompt';
    if (isIosDevice(opts.userAgent, opts.maxTouchPoints)) return 'ios';
    if (/android/i.test(opts.userAgent)) return 'android';
    return 'desktop';
}
