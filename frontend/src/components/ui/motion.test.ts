import { describe, expect, it } from 'vitest';
import { motionStyle } from './motion';

describe('motionStyle (sustituto de framer-motion)', () => {
    it('traduce la entrada de un modal a las variables de animate-in', () => {
        const r = motionStyle({ opacity: 0, y: 20, scale: 0.95 }, { opacity: 1, y: 0, scale: 1 }, { duration: 0.2 });
        expect(r.enters).toBe(true);
        expect(r.style).toMatchObject({ '--tw-enter-opacity': 0, '--tw-enter-translate-y': '20px', '--tw-enter-scale': 0.95, '--tw-duration': '200ms' });
    });

    it('conserva un desplazamiento fijo del estado final (aviso centrado con x: -50%)', () => {
        const r = motionStyle({ opacity: 0, y: 50, x: '-50%' }, { opacity: 1, y: 0, x: '-50%' });
        expect(r.style).toMatchObject({ transform: 'translateX(-50%)', '--tw-enter-translate-x': '-50%', '--tw-enter-translate-y': '50px' });
    });

    it('anima el ancho con una transición CSS y sin entrada', () => {
        const r = motionStyle(false, { width: 280 });
        expect(r.enters).toBe(false);
        expect(r.style).toMatchObject({ width: '280px' });
        expect(r.sized).toBe(true);
    });

    it('sin initial no anima', () => {
        expect(motionStyle(undefined, { opacity: 1 }).enters).toBe(false);
    });
});
