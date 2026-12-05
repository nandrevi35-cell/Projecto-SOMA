const fs = require('node:fs');

// Agrega al flujo de n8n el chat de WhatsApp de donde vino cada comprobante y cada texto
// (`chatJid` = remoteJid; termina en @g.us si llegó por un grupo), para que el backend
// sepa a qué grupo de ahorro va un pago de alguien que está en dos grupos
// (docs/comprobantes-varios-grupos.md). Desplegar el backend ANTES de importar esto: un
// backend viejo rechaza el campo nuevo (ValidationPipe forbidNonWhitelisted).
// Uso: node scripts/n8n-chat-jid.cjs <respaldo.json> <parcheado.json>
function patchWorkflow(workflow) {
  const result = structuredClone(workflow);
  const node = (name) => {
    const found = result.nodes.find((item) => item.name === name);
    if (!found) throw new Error(`Falta el nodo «${name}»`);
    return found;
  };

  const receipt = node('Enviar a Backend');
  if (!receipt.parameters.jsonBody.includes('chatJid')) {
    receipt.parameters.jsonBody = receipt.parameters.jsonBody.replace(
      "caption: $('Detectar Comprobante').item.json.caption,",
      "caption: $('Detectar Comprobante').item.json.caption, chatJid: $('Detectar Comprobante').item.json.remoteJid,",
    );
    if (!receipt.parameters.jsonBody.includes('chatJid')) throw new Error('No se pudo agregar chatJid a «Enviar a Backend»');
  }

  const detectText = node('Detectar Texto Suelto');
  if (!detectText.parameters.jsCode.includes('chatJid')) {
    detectText.parameters.jsCode = detectText.parameters.jsCode.replace('    text: msg,\n', "    text: msg,\n    chatJid: key.remoteJid || '',\n");
    if (!detectText.parameters.jsCode.includes('chatJid')) throw new Error('No se pudo agregar chatJid a «Detectar Texto Suelto»');
  }

  const sendText = node('Enviar Texto a Backend');
  if (!sendText.parameters.jsonBody.includes('chatJid')) {
    sendText.parameters.jsonBody = sendText.parameters.jsonBody.replace('text: $json.text }', 'text: $json.text, chatJid: $json.chatJid }');
    if (!sendText.parameters.jsonBody.includes('chatJid')) throw new Error('No se pudo agregar chatJid a «Enviar Texto a Backend»');
  }
  return result;
}
module.exports = { patchWorkflow };
if (require.main === module) {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination) throw new Error('Uso: node scripts/n8n-chat-jid.cjs <respaldo.json> <parcheado.json>');
  const input = JSON.parse(fs.readFileSync(source, 'utf8'));
  fs.writeFileSync(destination, JSON.stringify(Array.isArray(input) ? input.map(patchWorkflow) : patchWorkflow(input)), { mode: 0o600 });
}
