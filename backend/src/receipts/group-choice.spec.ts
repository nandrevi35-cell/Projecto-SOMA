import { chooseGroup, groupFromText, parseGroupAnswer, parseLinkCommand, pendingFocus, GroupOption, PendingCharge } from './group-choice';

const g2026: GroupOption = { groupId: 'g26', name: 'Grupo de ahorro y crédito 2026', slug: 'grupo-2026', cycleYear: 2026, asSoma: false };
const g2027: GroupOption = { groupId: 'g27', name: 'Grupo de Ahorro y Crédito 2027', slug: 'grupo-2027', cycleYear: 2027, asSoma: true };
const options = [g2026, g2027];

describe('groupFromText', () => {
    it('reconoce el año del ciclo', () => {
        expect(groupFromText('Pago de la cuota de enero 2027', options)).toBe('g27');
        expect(groupFromText('cuota de diciembre del 2026', options)).toBe('g26');
    });

    it('reconoce el código o el nombre completo del grupo, sin acentos ni mayúsculas', () => {
        expect(groupFromText('para grupo-2026 por favor', options)).toBe('g26');
        expect(groupFromText('GRUPO DE AHORRO Y CREDITO 2027', options)).toBe('g27');
    });

    it('«a nombre de SOMA» elige el grupo donde paga por SOMA; «el pago de soma» no', () => {
        expect(groupFromText('va a nombre de SOMA', options)).toBe('g27');
        expect(groupFromText('te mando el pago de soma', options)).toBeNull();
        expect(groupFromText('la cuota de soma', options)).toBeNull();
    });

    it('si menciona los dos grupos o ninguno, no adivina', () => {
        expect(groupFromText('2026 y 2027', options)).toBeNull();
        expect(groupFromText('mi cuota', options)).toBeNull();
        expect(groupFromText('', options)).toBeNull();
    });
});

describe('parseGroupAnswer', () => {
    it('acepta el número de la opción', () => {
        expect(parseGroupAnswer('1', options)).toBe('g26');
        expect(parseGroupAnswer(' *2* ', options)).toBe('g27');
        expect(parseGroupAnswer('2.', options)).toBe('g27');
        expect(parseGroupAnswer('3', options)).toBeNull();
    });

    it('en la respuesta basta decir «SOMA» o el año', () => {
        expect(parseGroupAnswer('el de soma', options)).toBe('g27');
        expect(parseGroupAnswer('es para el 2026', options)).toBe('g26');
        expect(parseGroupAnswer('gracias', options)).toBeNull();
    });
});

describe('chooseGroup', () => {
    it('la respuesta del socio manda sobre el grupo de WhatsApp y el texto', () => {
        expect(chooseGroup({ options, answeredGroupId: 'g26', chatGroupId: 'g27', text: '2027' })).toEqual({ groupId: 'g26', source: 'answer' });
    });

    it('luego el grupo de WhatsApp vinculado, y luego el texto', () => {
        expect(chooseGroup({ options, chatGroupId: 'g27', text: '2026' })).toEqual({ groupId: 'g27', source: 'whatsapp_group' });
        expect(chooseGroup({ options, text: 'enero 2027' })).toEqual({ groupId: 'g27', source: 'text' });
    });

    it('ignora un grupo de WhatsApp vinculado a un grupo que no es del remitente', () => {
        expect(chooseGroup({ options, chatGroupId: 'otro', text: '' })).toBeNull();
    });

    // Cargos con vencimiento en hora de Ecuador (fin del día 12 o 15 = 04:59:59Z del día siguiente).
    const due = (groupId: string, isoDay: string, pending = 20): PendingCharge => ({ groupId, dueDate: new Date(`${isoDay}T04:59:59.999Z`), pending });
    const dec7 = new Date('2026-12-08T04:32:00Z'); // 7 dic, 23:32 en Ecuador
    // Lo de la captura: debe $1 en el 2026 y SOMA ya tiene los valores del 2027 (vencen desde enero).
    const decemberCase = [due('g26', '2026-12-16', 1), due('g27', '2027-01-13'), due('g27', '2027-02-13'), due('g27', '2027-04-13', 10)];

    it('el único grupo abierto donde el monto calza exacto gana a «lo que debe ahora»', () => {
        // Caso del 14 dic: el pago del préstamo de 2026 no debe ir a 2027 solo porque allá hay cuotas.
        const charges = [due('g27', '2027-01-13'), due('g26', '2026-12-16', 525)];
        expect(chooseGroup({ options, text: '', pendingCharges: charges, receivedAt: dec7, amount: 525, exactGroupIds: ['g26'] }))
            .toEqual({ groupId: 'g26', source: 'exact' });
    });

    it('si calza exacto en dos grupos, o en uno cerrado, la regla del monto exacto no decide', () => {
        expect(chooseGroup({ options, text: '', pendingCharges: [due('g26', '2026-12-16')], receivedAt: dec7, amount: 20, exactGroupIds: ['g26', 'g27'] }))
            .toEqual({ groupId: 'g26', source: 'pending' });
        const closed2026 = [{ ...g2026, closed: true }, g2027];
        expect(chooseGroup({ options: closed2026, text: '', amount: 20, exactGroupIds: ['g26'] })).toEqual({ groupId: 'g27', source: 'open' });
    });

    it('lo que dijo el socio, el chat vinculado o el texto siguen mandando sobre el monto exacto', () => {
        expect(chooseGroup({ options, answeredGroupId: 'g27', exactGroupIds: ['g26'] })).toEqual({ groupId: 'g27', source: 'answer' });
        expect(chooseGroup({ options, text: 'enero 2027', exactGroupIds: ['g26'] })).toEqual({ groupId: 'g27', source: 'text' });
    });

    it('un depósito de ahorro extra no se ubica por el reparto de cuotas', () => {
        expect(chooseGroup({ options, text: 'ahorro extra', amount: 20, exactGroupIds: ['g26'] })).toBeNull();
    });

    it('si solo un grupo tiene algo por pagar, va ahí sin preguntar', () => {
        expect(chooseGroup({ options, text: '', pendingCharges: [due('g26', '2026-12-16')], receivedAt: dec7 })).toEqual({ groupId: 'g26', source: 'pending' });
        expect(chooseGroup({ options, text: null, pendingCharges: [due('g27', '2027-01-13'), due('otro', '2026-12-16')], receivedAt: dec7 }))
            .toEqual({ groupId: 'g27', source: 'pending' });
    });

    it('un grupo que todavía no empieza no le gana al que hoy tiene una deuda', () => {
        expect(chooseGroup({ options, text: '', pendingCharges: decemberCase, receivedAt: dec7, amount: 1 })).toEqual({ groupId: 'g26', source: 'pending' });
        // Aunque el monto no coincida con nada: lo que vence ahora va primero.
        expect(chooseGroup({ options, text: '', pendingCharges: decemberCase, receivedAt: dec7, amount: 20 })).toEqual({ groupId: 'g26', source: 'pending' });
        // Una cuota atrasada de meses anteriores también cuenta como deuda de hoy.
        expect(chooseGroup({ options, text: '', pendingCharges: [due('g26', '2026-10-16'), due('g27', '2027-01-13')], receivedAt: dec7 }))
            .toEqual({ groupId: 'g26', source: 'pending' });
    });

    it('si en ninguno vence nada este mes, va al del vencimiento más próximo', () => {
        const jan = [due('g26', '2027-01-16'), due('g27', '2027-02-13')];
        expect(chooseGroup({ options, text: '', pendingCharges: jan, receivedAt: dec7 })).toEqual({ groupId: 'g26', source: 'pending' });
    });

    it('si en los dos debe algo ahora, decide el monto cuando coincide con lo que debe en uno solo', () => {
        const both = [due('g26', '2026-12-16', 1), due('g26', '2026-11-16', 3), due('g27', '2026-12-13', 20)];
        expect(chooseGroup({ options, text: '', pendingCharges: both, receivedAt: dec7, amount: 1 })).toEqual({ groupId: 'g26', source: 'amount' });
        expect(chooseGroup({ options, text: '', pendingCharges: both, receivedAt: dec7, amount: 4 })).toEqual({ groupId: 'g26', source: 'amount' });
        expect(chooseGroup({ options, text: '', pendingCharges: both, receivedAt: dec7, amount: 20 })).toEqual({ groupId: 'g27', source: 'amount' });
        // Un monto que no es justo lo de ningún grupo, o que es lo de los dos, se pregunta.
        expect(chooseGroup({ options, text: '', pendingCharges: both, receivedAt: dec7, amount: 7 })).toBeNull();
        expect(chooseGroup({ options, text: '', pendingCharges: [due('g26', '2026-12-16'), due('g27', '2026-12-13')], receivedAt: dec7, amount: 20 })).toBeNull();
    });

    it('el mes se cuenta en hora de Ecuador', () => {
        // 1 de enero a las 02:00 UTC todavía es 31 de diciembre en Ecuador: lo de enero aún no vence «este mes».
        const newYearsEve = new Date('2027-01-01T02:00:00Z');
        const pending = [due('g26', '2026-12-16'), due('g27', '2027-01-13')];
        expect(chooseGroup({ options, text: '', pendingCharges: pending, receivedAt: newYearsEve })).toEqual({ groupId: 'g26', source: 'pending' });
        expect(pendingFocus(pending, new Date('2027-01-01T06:00:00Z')).groupIds.sort()).toEqual(['g26', 'g27']);
    });

    it('el chat vinculado no manda a un grupo donde hoy no debe nada si en otro sí debe', () => {
        expect(chooseGroup({ options, chatGroupId: 'g27', text: '', pendingCharges: decemberCase, receivedAt: dec7 })).toEqual({ groupId: 'g26', source: 'pending' });
        // Si en los dos debe algo ahora, decide el chat.
        const both = [due('g26', '2026-12-16'), due('g27', '2026-12-13')];
        expect(chooseGroup({ options, chatGroupId: 'g27', text: '', pendingCharges: both, receivedAt: dec7 })).toEqual({ groupId: 'g27', source: 'whatsapp_group' });
        // Si en ninguno debe, también decide el chat.
        expect(chooseGroup({ options, chatGroupId: 'g27', text: '', pendingCharges: [], receivedAt: dec7 })).toEqual({ groupId: 'g27', source: 'whatsapp_group' });
    });

    it('lo que escribió manda sobre los pendientes (un pago adelantado del grupo nuevo va a revisión, no al viejo)', () => {
        expect(chooseGroup({ options, text: 'cuota de enero 2027', pendingCharges: decemberCase, receivedAt: dec7 })).toEqual({ groupId: 'g27', source: 'text' });
    });

    it('con deuda de hoy en los dos grupos y nada más, sigue sin saberse', () => {
        expect(chooseGroup({ options, text: '', pendingCharges: [due('g26', '2026-12-16'), due('g27', '2026-12-13')], receivedAt: dec7 })).toBeNull();
    });

    it('si uno de sus grupos ya cerró, el pago va al que sigue abierto (salvo que diga otra cosa)', () => {
        const closed26 = { ...g2026, closed: true };
        const opts = [closed26, g2027];
        // Enero 2027: debe algo viejo en el 2026 y la cuota de enero en el 2027.
        const pending = [due('g26', '2026-11-16'), due('g27', '2027-01-13')];
        const jan = new Date('2027-01-05T15:00:00Z');
        expect(chooseGroup({ options: opts, text: '', pendingCharges: pending, receivedAt: jan })).toEqual({ groupId: 'g27', source: 'open' });
        expect(chooseGroup({ options: opts, text: 'lo que debo del 2026', pendingCharges: pending, receivedAt: jan })).toEqual({ groupId: 'g26', source: 'text' });
        expect(chooseGroup({ options: opts, answeredGroupId: 'g26', pendingCharges: pending, receivedAt: jan })).toEqual({ groupId: 'g26', source: 'answer' });
        // Si los dos están abiertos, sigue la regla de la deuda.
        expect(chooseGroup({ options, text: '', pendingCharges: pending, receivedAt: jan })).toBeNull();
    });

    it('un depósito de ahorro extra no se decide por los pendientes', () => {
        expect(chooseGroup({ options, text: 'ahorro extra', pendingCharges: decemberCase, receivedAt: dec7, amount: 1 })).toBeNull();
        expect(chooseGroup({ options, chatGroupId: 'g27', text: 'ahorro extra', pendingCharges: decemberCase, receivedAt: dec7 }))
            .toEqual({ groupId: 'g27', source: 'whatsapp_group' });
    });
});

describe('parseLinkCommand', () => {
    it('lee el código del grupo, solo o con «vincular»', () => {
        expect(parseLinkCommand('SOMA-7K3Q')).toBe('SOMA-7K3Q');
        expect(parseLinkCommand('  soma-7k3q ')).toBe('SOMA-7K3Q');
        expect(parseLinkCommand('vincular SOMA-7K3Q')).toBe('SOMA-7K3Q');
    });

    it('ignora cualquier otro mensaje, aunque mencione el código', () => {
        expect(parseLinkCommand('vincular 2027')).toBeNull();
        expect(parseLinkCommand('el código es SOMA-7K3Q')).toBeNull();
        expect(parseLinkCommand('SOMA-7K3QX')).toBeNull();
        expect(parseLinkCommand('pendientes')).toBeNull();
    });
});
