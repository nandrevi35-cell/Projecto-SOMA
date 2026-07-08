import { findMentionedDependents } from './dependent-mention';

describe('findMentionedDependents', () => {
    const ismael = { userId: 'ismael', firstName: 'Ismael' };
    const kevin = { userId: 'kevin', firstName: 'Kevin' };

    it('encuentra el nombre del dependiente mencionado en el texto', () => {
        expect(findMentionedDependents('le incluí la cuota de Ismael', [ismael, kevin])).toEqual([ismael]);
    });

    it('ignora tildes, mayúsculas y signos de puntuación', () => {
        expect(findMentionedDependents('¡También pagué la de ISMAEL!', [ismael])).toEqual([ismael]);
    });

    it('devuelve un arreglo vacío si el texto no menciona a ningún dependiente conocido', () => {
        expect(findMentionedDependents('mi pago de este mes', [ismael, kevin])).toEqual([]);
    });

    it('devuelve un arreglo vacío si el texto es null/undefined/vacío', () => {
        expect(findMentionedDependents(null, [ismael])).toEqual([]);
        expect(findMentionedDependents(undefined, [ismael])).toEqual([]);
        expect(findMentionedDependents('', [ismael])).toEqual([]);
    });

    it('devuelve todos los dependientes mencionados si el texto nombra a más de uno', () => {
        expect(findMentionedDependents('esto cubre a Ismael y a Kevin', [ismael, kevin])).toEqual([ismael, kevin]);
    });

    it('no confunde un nombre corto con una substring de otra palabra (match de palabra completa)', () => {
        const ana = { userId: 'ana', firstName: 'Ana' };
        expect(findMentionedDependents('vamos a tocar la campana', [ana])).toEqual([]); // "ana" está en "campana" pero no como palabra
        expect(findMentionedDependents('esto es para Ana', [ana])).toEqual([ana]);
    });
});
