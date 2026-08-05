// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ImageLightbox from './ImageLightbox';

// Primer test de componente del frontend (con React Testing Library): prueba la infra de
// render (jsdom) y sirve de plantilla para cubrir la UI crítica en próximos incrementos.
describe('ImageLightbox', () => {
    it('no renderiza nada cuando isOpen es false', () => {
        const { container } = render(<ImageLightbox isOpen={false} onClose={() => {}} src="/x.jpg" />);
        expect(container).toBeEmptyDOMElement();
    });

    it('muestra la imagen (con su alt) cuando isOpen es true', () => {
        render(<ImageLightbox isOpen onClose={() => {}} src="/comprobante.jpg" alt="Comprobante de Jenny" />);
        const img = screen.getByRole('img', { name: 'Comprobante de Jenny' });
        expect(img).toBeInTheDocument();
        expect(img).toHaveAttribute('src', '/comprobante.jpg');
    });

    it('llama onClose al hacer click en el botón de cerrar', async () => {
        const onClose = vi.fn();
        render(<ImageLightbox isOpen onClose={onClose} src="/x.jpg" />);
        await userEvent.click(screen.getByRole('button'));
        // El botón está dentro del backdrop (que también cierra), así que el click burbujea
        // y onClose se dispara -- cerrar es idempotente, no fijamos el conteo exacto.
        expect(onClose).toHaveBeenCalled();
    });

    it('un click en la imagen NO cierra (stopPropagation)', async () => {
        const onClose = vi.fn();
        render(<ImageLightbox isOpen onClose={onClose} src="/x.jpg" />);
        await userEvent.click(screen.getByRole('img'));
        expect(onClose).not.toHaveBeenCalled();
    });
});
