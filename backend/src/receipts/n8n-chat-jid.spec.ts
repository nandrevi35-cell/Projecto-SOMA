import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

type Node = { name: string; parameters: { jsCode?: string; jsonBody?: string } };
const { patchWorkflow } = createRequire(__filename)('../../scripts/n8n-chat-jid.cjs') as {
    patchWorkflow: (workflow: { nodes: Node[] }) => { nodes: Node[] };
};

// Los tres nodos tal como están en producción (sin cabeceras ni secretos).
const DETECT_TEXT = `const incomingBody = $input.item.json.body || $input.item.json;
const incomingData = Array.isArray(incomingBody.data) ? incomingBody.data[0] : incomingBody.data || incomingBody;
if (incomingData.key?.fromMe || incomingData.fromMe) return null;
const body = $input.item.json.body || $input.item.json;
let data = body.data || body;
if (Array.isArray(data)) data = data[0];
if (data.message?.imageMessage) return null;
const msg = data.message?.conversation || data.message?.extendedTextMessage?.text;
if (!msg) return null;
const key = data.key || {};
const senderJid = key.participantAlt || key.participant || key.remoteJid || '';
const phone = senderJid.replace(/@.*/, '');

return {
  json: {
    messageId: key.id || '',
    phone,
    text: msg,
  }
};`;
const workflow = () => ({
    nodes: [
        { name: 'Enviar a Backend', parameters: { jsonBody: "={{ { messageId: $('Detectar Comprobante').item.json.messageId, phone: $('Detectar Comprobante').item.json.phone, caption: $('Detectar Comprobante').item.json.caption, imageBase64: $json.base64, mimetype: $json.mimetype } }}" } },
        { name: 'Detectar Texto Suelto', parameters: { jsCode: DETECT_TEXT } },
        { name: 'Enviar Texto a Backend', parameters: { jsonBody: '={{ { messageId: $json.messageId, phone: $json.phone, text: $json.text } }}' } },
    ],
});

describe('n8n-chat-jid', () => {
    it('manda el chat de origen del comprobante y del texto', () => {
        const patched = patchWorkflow(workflow());
        const byName = new Map(patched.nodes.map((n) => [n.name, n.parameters]));
        expect(byName.get('Enviar a Backend')!.jsonBody).toContain("chatJid: $('Detectar Comprobante').item.json.remoteJid");
        expect(byName.get('Enviar Texto a Backend')!.jsonBody).toContain('chatJid: $json.chatJid, fromMe: $json.fromMe }');

        const run = (data: unknown) => runInNewContext(`(() => { ${byName.get('Detectar Texto Suelto')!.jsCode} })()`, {
            $input: { item: { json: { data } } },
        }) as { json: { phone: string; chatJid: string; fromMe: boolean } } | null;
        const fromGroup = run({ key: { id: 'm1', remoteJid: '120363@g.us', participant: '593991112233@s.whatsapp.net' }, message: { conversation: '2' } });
        expect(fromGroup!.json).toMatchObject({ phone: '593991112233', chatJid: '120363@g.us', fromMe: false });

        // Desde el número de SOMA solo pasa el código de un grupo.
        const code = run({ key: { id: 'm2', remoteJid: '120363@g.us', fromMe: true }, message: { conversation: ' soma-7k3q ' } });
        expect(code!.json).toMatchObject({ chatJid: '120363@g.us', fromMe: true });
        expect(run({ key: { id: 'm3', remoteJid: '120363@g.us', fromMe: true }, message: { conversation: 'Buenos días a todos' } })).toBeNull();
        expect(run({ key: { id: 'm4', remoteJid: '593991112233@s.whatsapp.net', fromMe: true }, message: { conversation: 'tu código es SOMA-7K3Q' } })).toBeNull();
    });

    it('aplicarlo dos veces no duplica nada', () => {
        const once = patchWorkflow(workflow());
        expect(patchWorkflow(once)).toEqual(once);
    });
});
