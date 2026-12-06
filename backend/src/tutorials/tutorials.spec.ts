import { isTutorialName, parseByteRange, tutorialFile } from './tutorials';

describe('videos tutoriales', () => {
    it('solo nombres conocidos (sin rutas)', () => {
        expect(isTutorialName('prestamo')).toBe(true);
        expect(isTutorialName('../prestamo')).toBe(false);
        expect(isTutorialName('otro')).toBe(false);
    });

    it('video y portada, nada más', () => {
        expect(tutorialFile('prestamo.mp4')).toMatchObject({ name: 'prestamo', contentType: 'video/mp4' });
        expect(tutorialFile('prestamo.jpg')).toMatchObject({ name: 'prestamo', contentType: 'image/jpeg' });
        expect(tutorialFile('prestamo')).toBeNull();
        expect(tutorialFile('prestamo.mp4.exe')).toBeNull();
        expect(tutorialFile('../prestamo.mp4')).toBeNull();
        expect(tutorialFile('otro.mp4')).toBeNull();
    });

    it('rangos de bytes', () => {
        expect(parseByteRange(undefined, 100)).toBeNull();
        expect(parseByteRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
        expect(parseByteRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
        expect(parseByteRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
        expect(parseByteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
        expect(parseByteRange('bytes=100-', 100)).toBe('invalid');
        expect(parseByteRange('bytes=20-10', 100)).toBe('invalid');
        expect(parseByteRange('items=0-1', 100)).toBe('invalid');
        expect(parseByteRange('bytes=-', 100)).toBe('invalid');
    });
});
