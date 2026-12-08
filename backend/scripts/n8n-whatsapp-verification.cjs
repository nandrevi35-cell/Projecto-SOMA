// Parche del workflow de n8n "Verificación Humanizada SOMA": la verificación del número en el
// registro pasa a decidirla el backend (POST /webhooks/whatsapp-verification).
//
// Antes el workflow consultaba SOMAdb y marcaba whatsapp_verified = true para CUALQUIER cédula
// que llegara en "Mi cédula es: ...", sin comprobar que el mensaje viniera del número
// registrado. Este parche:
//   - deja en "Extraer Cedula" la cédula, el chat al que responder (`sender`, igual que antes),
//     el teléfono real del remitente (`phone`, también cuando WhatsApp usa un "@lid") y el id
//     del mensaje con su chat (`messageId`, `chatJid`), para que el backend le ponga «visto»;
//   - quita los nodos que leían y escribían la base directamente;
//   - añade "Verificar en Backend", clonado del nodo ya autenticado que envía textos al backend
//     (conserva su cabecera x-webhook-secret sin copiar el secreto aquí);
//   - conecta: Extraer Cedula → Verificar en Backend → Espera Humana → Enviar WhatsApp Final;
//   - arma el cuerpo de "Enviar WhatsApp Final" con JSON.stringify, porque los textos del backend
//     llevan saltos de línea y comillas que, pegados tal cual dentro del JSON, lo romperían.
//
// Uso (ver docs/activacion-de-cuentas.md):
//   node scripts/n8n-whatsapp-verification.cjs <backup.json> <parcheado.json>
const fs = require('node:fs');

const REMOVED = [
  'Consultar Usuario', 'Usuario Existe?', 'Ya Verificado?', 'Verificar Usuario',
  'Generar Respuesta Humana (Nuevo)', 'Generar Respuesta Humana (Ya Verif)', 'Generar Respuesta Humana (No Existe)',
];

const EXTRACT_CODE = `const incomingBody = $input.item.json.body || $input.item.json;
const incomingData = Array.isArray(incomingBody.data) ? incomingBody.data[0] : incomingBody.data || incomingBody;
if (incomingData.key?.fromMe || incomingData.fromMe) return null;
const body = $input.item.json.body || $input.item.json;
let data = body.data || body;
if (Array.isArray(data)) data = data[0];

const msg = data.message?.conversation || data.message?.extendedTextMessage?.text || data.content || '';
const match = msg.match(/Mi c[eé]dula es[:\\s]*(\\d{10})/i);
if (!match) return null;

const key = data.key || {};
// Chat al que se responde (igual que antes) y teléfono REAL de quien escribe: cuando WhatsApp
// oculta el número detrás de un "@lid", el teléfono viaja en remoteJidAlt/senderPn. Si no hay
// forma de saberlo, el backend no verifica y pide escribir desde el número registrado.
const sender = (key.remoteJid || data.from || '').replace('@s.whatsapp.net', '');
const phone = key.remoteJidAlt || key.senderPn || data.senderPn || key.participantAlt || key.participant || key.remoteJid || '';
// Id del mensaje y chat de origen: el backend le pone «visto» al mensaje que responde.
return { json: { cedula: match[1], sender, phone, messageId: key.id || '', chatJid: key.remoteJid || '' } };`;

function patchWorkflow(workflow) {
  const result = structuredClone(workflow);
  const extract = result.nodes.find((node) => node.name === 'Extraer Cedula');
  const base = result.nodes.find((node) => node.name === 'Enviar Texto a Backend');
  const wait = result.nodes.find((node) => node.name === 'Espera Humana');
  const send = result.nodes.find((node) => node.name === 'Enviar WhatsApp Final');
  if (!extract || !base || !wait || !send)
    throw new Error('Faltan nodos esperados (Extraer Cedula, Enviar Texto a Backend, Espera Humana o Enviar WhatsApp Final)');

  extract.parameters.jsCode = EXTRACT_CODE;

  result.nodes = result.nodes.filter((node) => !REMOVED.includes(node.name) && node.name !== 'Verificar en Backend');
  const verify = structuredClone(base);
  verify.id = 'soma-whatsapp-verification';
  verify.name = 'Verificar en Backend';
  verify.position = [extract.position?.[0] + 250 || 750, extract.position?.[1] || 300];
  verify.parameters.url = verify.parameters.url.replace('whatsapp-text', 'whatsapp-verification');
  verify.parameters.sendBody = true;
  verify.parameters.specifyBody = 'json';
  verify.parameters.contentType = 'json';
  verify.parameters.jsonBody = '={{ JSON.stringify({ cedula: $json.cedula, phone: $json.phone, messageId: $json.messageId, chatJid: $json.chatJid }) }}';
  delete verify.parameters.bodyParameters;
  verify.retryOnFail = true;
  verify.maxTries = 3;
  verify.waitBetweenTries = 2000;
  verify.parameters.options = { ...verify.parameters.options, timeout: 25000 };
  result.nodes.push(verify);

  send.parameters.specifyBody = 'json';
  send.parameters.jsonBody = "={{ JSON.stringify({ number: $('Extraer Cedula').item.json.sender, text: $json.text }) }}";

  for (const name of REMOVED) delete result.connections[name];
  result.connections['Extraer Cedula'] = { main: [[{ node: 'Verificar en Backend', type: 'main', index: 0 }]] };
  result.connections['Verificar en Backend'] = { main: [[{ node: wait.name, type: 'main', index: 0 }]] };
  return result;
}

module.exports = { patchWorkflow, REMOVED };

if (require.main === module) {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination) throw new Error('Uso: node scripts/n8n-whatsapp-verification.cjs <backup.json> <parcheado.json>');
  const input = JSON.parse(fs.readFileSync(source, 'utf8'));
  const patched = Array.isArray(input) ? input.map(patchWorkflow) : patchWorkflow(input);
  fs.writeFileSync(destination, JSON.stringify(patched, null, 2), { mode: 0o600 });
}
