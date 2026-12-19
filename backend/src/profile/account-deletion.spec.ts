import { cedulaHint, cleanDeletionReason, planDeletion } from './account-deletion';

describe('Eliminar mi cuenta (reglas)', () => {
    it('limpia el motivo y lo deja opcional', () => {
        expect(cleanDeletionReason(undefined)).toBeNull();
        expect(cleanDeletionReason('   ')).toBeNull();
        expect(cleanDeletionReason('  Ya no\n participo\u0007 ')).toBe('Ya no participo');
        expect(() => cleanDeletionReason('x'.repeat(301))).toThrow(/300/);
        expect(() => cleanDeletionReason(5)).toThrow();
    });

    it('de la cédula solo quedan los tres últimos dígitos', () => {
        expect(cedulaHint('0912345678')).toBe('…678');
        expect(cedulaHint(null)).toBeNull();
    });

    it('sin historial se borra; con historial se cierra', () => {
        const base = { financialHistory: false, referencedByOthers: false, openGroups: [], openResponsibilities: [] };
        expect(planDeletion(base)).toEqual({ outcome: 'deleted', blockers: [] });
        expect(planDeletion({ ...base, financialHistory: true }).outcome).toBe('closed');
        expect(planDeletion({ ...base, referencedByOthers: true }).outcome).toBe('closed');
    });

    it('un ciclo abierto o alguien a su cargo lo impide por ahora', () => {
        const plan = planDeletion({
            financialHistory: true, referencedByOthers: false,
            openGroups: ['Grupo 2027', 'Grupo 2027', 'Familia'], openResponsibilities: ['Ana Ruiz'],
        });
        expect(plan.blockers).toEqual([
            'Todavía es socio de Grupo 2027 y Familia, con el ciclo abierto. Espera a que cierre o sácalo del grupo si no tiene dinero.',
            'Todavía responde por Ana Ruiz en un ciclo abierto. Cambia primero el responsable o el aval.',
        ]);
    });
});
