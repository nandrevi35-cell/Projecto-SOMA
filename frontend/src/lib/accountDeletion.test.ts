import { describe, expect, it } from 'vitest';
import { deletionOutcomeText, deletionStatusView } from './accountDeletion';

const base = { id: 'd1', reason: null, resolutionNote: null, resolvedAt: null, createdAt: '2026-12-19T12:00:00Z' };

describe('Eliminar mi cuenta', () => {
    it('sin pedido no muestra nada', () => {
        expect(deletionStatusView(null)).toBeNull();
        expect(deletionStatusView({ ...base, status: 'completed' })).toBeNull();
    });

    it('pendiente se puede cancelar', () => {
        expect(deletionStatusView({ ...base, status: 'pending' })).toMatchObject({ title: 'Pediste eliminar tu cuenta', canCancel: true });
    });

    it('la respuesta de la administración llega al socio', () => {
        const view = deletionStatusView({ ...base, status: 'rejected', resolutionNote: 'Termina primero el ciclo 2027' });
        expect(view).toMatchObject({ title: 'Tu cuenta sigue activa', canCancel: false });
        expect(view?.text).toContain('Termina primero el ciclo 2027');
    });

    it('la administración ve qué pasará', () => {
        expect(deletionOutcomeText('deleted')).toMatch(/se borra la cuenta/);
        expect(deletionOutcomeText('closed')).toMatch(/se cierra/);
    });
});
