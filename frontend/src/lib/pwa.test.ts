import { describe, expect, it } from 'vitest';
import { installPlatform, isIosDevice, isSomaApp } from './pwa';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A145M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('instalación de SOMA como app', () => {
    it('ya instalada gana sobre todo lo demás', () => {
        expect(installPlatform({ userAgent: ANDROID, standalone: true, canPrompt: true })).toBe('installed');
    });

    it('si el navegador ofrece instalar, se usa el botón', () => {
        expect(installPlatform({ userAgent: ANDROID, standalone: false, canPrompt: true })).toBe('prompt');
        expect(installPlatform({ userAgent: WINDOWS, standalone: false, canPrompt: true })).toBe('prompt');
    });

    it('iPhone y iPad (aunque diga Mac) muestran los pasos de Compartir', () => {
        expect(installPlatform({ userAgent: IPHONE, standalone: false, canPrompt: false })).toBe('ios');
        expect(isIosDevice(IPAD_DESKTOP, 5)).toBe(true);
        expect(isIosDevice(IPAD_DESKTOP, 0)).toBe(false);
    });

    it('Android sin oferta automática muestra el menú del navegador; computadora aparte', () => {
        expect(installPlatform({ userAgent: ANDROID, standalone: false, canPrompt: false })).toBe('android');
        expect(installPlatform({ userAgent: WINDOWS, standalone: false, canPrompt: false })).toBe('desktop');
    });
});

describe('isSomaApp', () => {
    it('reconoce la WebView de la app Android de SOMA', () => {
        expect(isSomaApp('Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 SomaApp/0.4.0')).toBe(true);
    });
    it('no confunde un navegador normal', () => {
        expect(isSomaApp('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe(false);
        expect(isSomaApp('SomaAppX')).toBe(false);
    });
});
