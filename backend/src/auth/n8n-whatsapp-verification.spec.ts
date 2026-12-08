import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

type Node = { name: string; id?: string; position?: number[]; parameters: Record<string, unknown> };
type Workflow = { nodes: Node[]; connections: Record<string, { main: { node: string }[][] }> };
const { patchWorkflow, REMOVED } = createRequire(__filename)('../../scripts/n8n-whatsapp-verification.cjs') as {
    patchWorkflow: (workflow: Workflow) => Workflow;
    REMOVED: string[];
};

const original = (): Workflow => ({
    nodes: [
        { name: 'Webhook', parameters: {} },
        { name: 'Extraer Cedula', position: [250, 300], parameters: { jsCode: 'return null;' } },
        ...REMOVED.map((name) => ({ name, parameters: {} })),
        { name: 'Espera Humana', parameters: {} },
        { name: 'Enviar WhatsApp Final', parameters: {} },
        {
            name: 'Enviar Texto a Backend',
            parameters: {
                url: 'http://soma-backend-bzwric:3001/webhooks/whatsapp-text',
                headerParameters: { parameters: [{ name: 'x-webhook-secret', value: 'solo-prueba' }] },
                bodyParameters: { parameters: [] },
                options: {},
            },
        },
    ],
    connections: {
        Webhook: { main: [[{ node: 'Extraer Cedula' }]] },
        'Extraer Cedula': { main: [[{ node: 'Consultar Usuario' }]] },
        'Consultar Usuario': { main: [[{ node: 'Usuario Existe?' }]] },
        'Espera Humana': { main: [[{ node: 'Enviar WhatsApp Final' }]] },
    },
});

describe('parche de n8n para la verificación del número', () => {
    const patched = patchWorkflow(original());
    const node = (name: string) => patched.nodes.find((n) => n.name === name);

    it('quita los nodos que marcaban la cuenta como verificada directo en la base', () => {
        for (const name of REMOVED) expect(node(name)).toBeUndefined();
        for (const name of REMOVED) expect(patched.connections[name]).toBeUndefined();
    });

    it('delega en el backend conservando el secreto del nodo ya autenticado', () => {
        const verify = node('Verificar en Backend')!;
        expect(verify.parameters.url).toBe('http://soma-backend-bzwric:3001/webhooks/whatsapp-verification');
        expect(verify.parameters.headerParameters).toEqual({ parameters: [{ name: 'x-webhook-secret', value: 'solo-prueba' }] });
        expect(verify.parameters.bodyParameters).toBeUndefined();
        expect(patched.connections['Extraer Cedula'].main[0][0].node).toBe('Verificar en Backend');
        expect(patched.connections['Verificar en Backend'].main[0][0].node).toBe('Espera Humana');
    });

    it('responde con un cuerpo JSON escapado aunque el texto tenga saltos de línea', () => {
        expect(node('Enviar WhatsApp Final')!.parameters.jsonBody).toBe(
            "={{ JSON.stringify({ number: $('Extraer Cedula').item.json.sender, text: $json.text }) }}",
        );
    });

    it('aplicarlo dos veces da el mismo resultado', () => {
        expect(patchWorkflow(patched).nodes.filter((n) => n.name === 'Verificar en Backend')).toHaveLength(1);
    });

    const run = (data: unknown) =>
        runInNewContext('(()=>{' + String(node('Extraer Cedula')!.parameters.jsCode) + '})()', {
            $input: { item: { json: { body: { data } } } },
        }) as { json: { cedula: string; sender: string; phone: string } } | null;

    it('extrae cédula, chat de respuesta y teléfono en un chat normal', () => {
        expect(run({ key: { remoteJid: '593991234535@s.whatsapp.net', id: 'MSG1' }, message: { conversation: 'Hola SOMA, solicito validación. Mi cédula es: 1712345678' } }))
            .toEqual({ json: { cedula: '1712345678', sender: '593991234535', phone: '593991234535@s.whatsapp.net', messageId: 'MSG1', chatJid: '593991234535@s.whatsapp.net' } });
    });

    it('envía al backend el id del mensaje y su chat, para el visto', () => {
        const once = patchWorkflow(original());
        const body = String(once.nodes.find((n) => n.name === 'Verificar en Backend')?.parameters.jsonBody);
        expect(body).toContain('messageId: $json.messageId');
        expect(body).toContain('chatJid: $json.chatJid');
        // Idempotente: parchear otra vez no cambia nada.
        expect(patchWorkflow(once)).toEqual(once);
    });

    it('usa el teléfono real cuando WhatsApp oculta el número con un @lid', () => {
        const result = run({ key: { remoteJid: '123456789012345@lid', remoteJidAlt: '593991234535@s.whatsapp.net' }, message: { conversation: 'Mi cédula es 1712345678' } });
        expect(result?.json.phone).toBe('593991234535@s.whatsapp.net');
        expect(result?.json.sender).toBe('123456789012345@lid');
    });

    it('ignora mensajes propios y textos sin cédula', () => {
        expect(run({ key: { fromMe: true, remoteJid: 'x' }, message: { conversation: 'Mi cédula es 1712345678' } })).toBeNull();
        expect(run({ key: { remoteJid: 'x' }, message: { conversation: 'hola' } })).toBeNull();
    });
});
