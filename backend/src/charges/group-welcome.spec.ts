import { buildGroupWelcomeDocumentCaption, buildGroupWelcomeFamilyMessage, buildGroupWelcomeMessage, parseWelcomeDocument, summarizeWelcomeCharges, welcomeConfig, welcomeDocumentKey, welcomeRecipients, welcomeWindowOpen, type WelcomeCharge } from './group-welcome';

const due = (m0: number, day = 15) => new Date(Date.UTC(2027, m0, day + 1, 4, 59, 59)).toISOString();
const year: WelcomeCharge[] = [
    ...Array.from({ length: 11 }, (_, m) => ({ type: 'fee', period: `2027-${String(m + 1).padStart(2, '0')}`, amount: '20.00', due_date: due(m), status: 'pending' })),
    ...Array.from({ length: 12 }, (_, m) => ({ type: 'adminFee', period: `2027-${String(m + 1).padStart(2, '0')}`, amount: '0.50', due_date: due(m), status: 'pending' })),
    { type: 'agasajo', period: '2027-01', amount: '20.00', due_date: due(3), status: 'pending' },
];

describe('bienvenida al ciclo', () => {
    it('separa lo de enero y resume el ciclo por concepto', () => {
        const s = summarizeWelcomeCharges(year);
        expect(s.firstDue).toBe(due(0));
        expect(s.firstDueItems).toEqual([{ label: 'Cuota mensual', short: 'cuota', amount: 20 }, { label: 'Cuota de gestión', short: 'gestión', amount: 0.5 }]);
        expect(s.firstDueTotal).toBe(20.5);
        expect(s.concepts.map((c) => [c.label, c.each, c.count, c.total])).toEqual([
            ['Cuota mensual', 20, 11, 220],
            ['Cuota de gestión', 0.5, 12, 6],
            ['Agasajo', 20, 1, 20],
        ]);
        expect(s.total).toBe(246);
    });

    it('cuenta solo lo que falta: un abono adelantado baja el monto, lo pagado no aparece', () => {
        const s = summarizeWelcomeCharges([
            { ...year[0], status: 'paid', paid_amount: '20.00' },
            { ...year[1], status: 'partial', paid_amount: '5.00' },
            year[23],
        ]);
        expect(s.firstDue).toBe(due(1));
        expect(s.firstDueTotal).toBe(15);
        expect(s.concepts[0]).toMatchObject({ label: 'Cuota mensual', each: 15, count: 1 });
        expect(s.total).toBe(35);
    });

    it('el texto dice para cuándo, cuánto y cómo pagar', () => {
        const text = buildGroupWelcomeMessage({ firstName: 'ana', groupName: 'Grupo', summary: summarizeWelcomeCharges(year), skipsDecember: true, extraSavingsMin: 20 });
        expect(text).toContain('*SOMA · Bienvenida al grupo*');
        expect(text).toContain('Hola, ana.');
        expect(text).toContain('*Para el 15/01/2027:* $40.50'); // el agasajo de enero suma al total
        expect(text).toContain('• Cuota mensual: $20.00 al mes, 11 pagos (de enero a noviembre), el día 15.');
        expect(text).toContain('• Agasajo: $20.00, hasta el 15/04/2027.');
        expect(text).toContain('Total: $246.00');
        expect(text).toContain('En diciembre no hay cuota mensual');
        expect(text).toContain('«ahorro extra»');
        expect(text).not.toMatch(/undefined|NaN/);
    });

    it('al responsable le dice por quién le escribe; sin cargos no inventa montos', () => {
        const head = buildGroupWelcomeMessage({ firstName: 'Mateo', recipientName: 'Ana', groupName: 'G', summary: summarizeWelcomeCharges(year) });
        expect(head).toContain('Hola, Ana. Te escribimos por Mateo');
        const empty = buildGroupWelcomeMessage({ firstName: 'Ana', groupName: 'G', summary: summarizeWelcomeCharges([]) });
        expect(empty).toContain('no tienes valores por pagar');
        expect(empty).not.toContain('ahorro extra');
    });

    it('elige el teléfono como los recordatorios, también cuando el dependiente comparte el del jefe', () => {
        expect(welcomeRecipients({ mode: 'own', own: '0991', head: '0992' })).toEqual(['own']);
        expect(welcomeRecipients({ mode: 'head_only', own: '0991', head: '0992' })).toEqual(['head']);
        expect(welcomeRecipients({ mode: 'both', own: '0991', head: '0992' })).toEqual(['own', 'head']);
        // Mismo número que el jefe: antes no salía nada con head_only.
        expect(welcomeRecipients({ mode: 'head_only', own: '0992', head: '0992' })).toEqual(['head']);
        expect(welcomeRecipients({ mode: 'both', own: '0992', head: '0992' })).toEqual(['own']);
        // Sin teléfono propio, al jefe si lo tiene; sin jefe, a su número; sin nada, a nadie.
        expect(welcomeRecipients({ mode: 'head_only', own: '', head: '0992' })).toEqual(['head']);
        expect(welcomeRecipients({ mode: 'head_only', own: '0991', head: null })).toEqual(['own']);
        expect(welcomeRecipients({ mode: null, own: null, head: null })).toEqual([]);
    });

    it('el PDF va una vez por teléfono', () => {
        expect(welcomeDocumentKey('g1', '+593 99 123-4567')).toBe(welcomeDocumentKey('g1', '593991234567'));
        expect(welcomeDocumentKey('g1', '0991')).not.toBe(welcomeDocumentKey('g2', '0991'));
    });

    it('avisa el cambio de día de pago a quien estuvo en el ciclo anterior', () => {
        const single = buildGroupWelcomeMessage({ firstName: 'Ana', groupName: 'G', summary: summarizeWelcomeCharges(year), dueDayChange: { from: 15, to: 12 } });
        expect(single).toContain('*Cambio importante:* desde este ciclo, todos los pagos se hacen hasta el *día 12* de cada mes (antes era hasta el 15).');
        // Va justo después del saludo, antes de los montos.
        expect(single.indexOf('Cambio importante')).toBeLessThan(single.indexOf('Para el'));
        expect(buildGroupWelcomeMessage({ firstName: 'Ana', groupName: 'G', summary: summarizeWelcomeCharges(year) })).not.toContain('Cambio importante');
        const family = buildGroupWelcomeFamilyMessage({
            recipientName: 'Ana', groupName: 'G', dueDayChange: { from: 15, to: 12 },
            people: [{ firstName: 'Ana', own: true, summary: summarizeWelcomeCharges(year) }, { firstName: 'Teo', own: false, summary: summarizeWelcomeCharges(year) }],
        });
        expect(family.match(/Cambio importante/g)).toHaveLength(1);
    });

    it('el agasajo se pide desde enero y se puede pagar hasta su vencimiento', () => {
        const summary = summarizeWelcomeCharges(year);
        expect(summary.firstDueItems.map((i) => i.label)).toEqual(['Cuota mensual', 'Cuota de gestión']);
        expect(summary.flexibleItems).toEqual([expect.objectContaining({ label: 'Agasajo', amount: 20, from: '2027-01' })]);
        const text = buildGroupWelcomeMessage({ firstName: 'Ana', groupName: 'G', summary, hasDocument: true });
        // El agasajo va dentro del bloque de enero y suma al total, con su nota de plazo.
        expect(text).toContain([
            '*Para el 15/01/2027:* $40.50',
            '• Cuota mensual: $20.00',
            '• Cuota de gestión: $0.50',
            '• Agasajo: $20.00',
            'Si no puedes pagar el agasajo en enero, puedes hacerlo en febrero, marzo o, a más tardar, el 15/04/2027.',
        ].join('\n'));
    });

    it('con el PDF no repite los valores del año, el ahorro extra ni lo de diciembre', () => {
        const text = buildGroupWelcomeMessage({ firstName: 'Ana', groupName: 'G', summary: summarizeWelcomeCharges(year), hasDocument: true, skipsDecember: true, extraSavingsMin: 20 });
        expect(text).toContain('Enseguida te enviamos la ficha y el reglamento');
        expect(text).not.toMatch(/en el ciclo:|Ahorro extra|En diciembre/);
        const family = buildGroupWelcomeFamilyMessage({
            recipientName: 'Nixon', groupName: 'G', hasDocument: true,
            people: [{ firstName: 'Nixon', own: true, summary: summarizeWelcomeCharges(year) }, { firstName: 'SOMA', own: false, isSoma: true, summary: summarizeWelcomeCharges(year.filter((c) => c.type !== 'adminFee')) }],
        });
        expect(family).toContain([
            '*Para el 15/01/2027:* $80.50 en total',
            '• Tú: $40.50 (cuota $20.00, gestión $0.50 y agasajo $20.00)',
            '• SOMA: $40.00 (cuota $20.00 y agasajo $20.00)',
            'Si no pueden pagar el agasajo en enero, pueden hacerlo en febrero, marzo o, a más tardar, el 15/04/2027.',
        ].join('\n'));
        expect(family).not.toMatch(/en el ciclo:/);
    });

    it('sale desde el 1 de enero del ciclo, de 8:30 a 20:00 de Ecuador', () => {
        expect(welcomeWindowOpen(2027, new Date('2027-01-01T13:29:00Z'))).toBe(false); // 8:29
        expect(welcomeWindowOpen(2027, new Date('2027-01-01T13:30:00Z'))).toBe(true); // 8:30
        expect(welcomeWindowOpen(2027, new Date('2027-01-02T00:59:00Z'))).toBe(true); // 19:59 del 1
        expect(welcomeWindowOpen(2027, new Date('2027-01-02T01:00:00Z'))).toBe(false); // 20:00
        expect(welcomeWindowOpen(2027, new Date('2026-12-31T15:00:00Z'))).toBe(false);
        expect(welcomeWindowOpen(2026, new Date('2027-01-05T15:00:00Z'))).toBe(false);
        expect(welcomeWindowOpen(2027, new Date('2027-03-10T15:00:00Z'))).toBe(true);
    });

    it('está apagada salvo que se encienda', () => {
        expect(welcomeConfig({}).enabled).toBe(false);
        expect(welcomeConfig({ welcome: { enabled: 'true' } }).enabled).toBe(false);
        expect(welcomeConfig({ welcome: { enabled: true } }).enabled).toBe(true);
    });
});

describe('PDF de la bienvenida', () => {
    const pdf = Buffer.from('%PDF-1.7\n%prueba\n').toString('base64');

    it('acepta un PDF y limpia el nombre', () => {
        const parsed = parseWelcomeDocument({ fileName: ' Ficha/ciclo ', contentBase64: pdf });
        expect(parsed.fileName).toBe('Ficha_ciclo.pdf');
        expect(parsed.content.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('rechaza lo que no es PDF o no es base64', () => {
        expect(() => parseWelcomeDocument({ fileName: 'x.pdf', contentBase64: Buffer.from('\x89PNG....').toString('base64') })).toThrow('no es un PDF');
        expect(() => parseWelcomeDocument({ fileName: 'x.pdf', contentBase64: 'no es base64!' })).toThrow('Archivo inválido');
    });

    it('el texto del PDF dice qué trae', () => {
        const text = buildGroupWelcomeDocumentCaption({ groupName: 'Grupo 2027' });
        expect(text).toContain('*SOMA · Ficha y reglamento del grupo*');
        expect(text).toContain('Grupo: Grupo 2027');
    });
});
