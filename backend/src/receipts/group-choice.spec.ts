import { chooseGroup, groupFromText, parseGroupAnswer, parseLinkCommand, GroupOption } from './group-choice';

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

    it('si solo un grupo tiene algo por pagar, va ahí sin preguntar', () => {
        // Diciembre: el grupo nuevo todavía no tiene cargos.
        expect(chooseGroup({ options, text: '', pendingGroupIds: ['g26'] })).toEqual({ groupId: 'g26', source: 'pending' });
        expect(chooseGroup({ options, text: null, pendingGroupIds: ['g27', 'otro'] })).toEqual({ groupId: 'g27', source: 'pending' });
    });

    it('el chat vinculado no manda a un grupo donde no debe nada si en otro sí debe', () => {
        expect(chooseGroup({ options, chatGroupId: 'g27', text: '', pendingGroupIds: ['g26'] })).toEqual({ groupId: 'g26', source: 'pending' });
        // Si en los dos debe algo, decide el chat.
        expect(chooseGroup({ options, chatGroupId: 'g27', text: '', pendingGroupIds: ['g26', 'g27'] })).toEqual({ groupId: 'g27', source: 'whatsapp_group' });
        // Si en ninguno debe, también decide el chat.
        expect(chooseGroup({ options, chatGroupId: 'g27', text: '', pendingGroupIds: [] })).toEqual({ groupId: 'g27', source: 'whatsapp_group' });
    });

    it('lo que escribió manda sobre los pendientes (un pago adelantado del grupo nuevo va a revisión, no al viejo)', () => {
        expect(chooseGroup({ options, text: 'cuota de enero 2027', pendingGroupIds: ['g26'] })).toEqual({ groupId: 'g27', source: 'text' });
    });

    it('con pendientes en los dos grupos y nada más, sigue sin saberse', () => {
        expect(chooseGroup({ options, text: '', pendingGroupIds: ['g26', 'g27'] })).toBeNull();
    });

    it('un depósito de ahorro extra no se decide por los pendientes', () => {
        expect(chooseGroup({ options, text: 'ahorro extra', pendingGroupIds: ['g26'] })).toBeNull();
        expect(chooseGroup({ options, chatGroupId: 'g27', text: 'ahorro extra', pendingGroupIds: ['g26'] })).toEqual({ groupId: 'g27', source: 'whatsapp_group' });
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
