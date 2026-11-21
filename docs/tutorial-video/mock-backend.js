// Backend simulado solo para grabar el tutorial: responde como el NestJS real en los pasos de
// registro y activación, sin base de datos ni WhatsApp.
const http = require('http');
let statusPolls = 0; let verified = false;
const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const url = req.url || '';
    console.log(req.method, url);
    if (url.startsWith('/auth/recover-request')) return send(res, 201, { success: true, message: 'Código enviado', phoneHint: '47', activation: true });
    if (url.startsWith('/auth/recover-verify')) return send(res, 201, { success: true, message: 'Contraseña actualizada' });
    if (url.startsWith('/auth/register')) { verified = false; return send(res, 201, { success: true, userId: 'demo' }); }
    if (url.startsWith('/auth/check-status')) { statusPolls++; return send(res, 200, { found: true, whatsapp_verified: verified }); }
    if (url.startsWith('/auth/login')) return send(res, 400, { message: 'Tu cuenta necesita activarse.', code: 'ACTIVATION_REQUIRED', statusCode: 400 });
    if (url.startsWith('/__verify')) { verified = true; return send(res, 200, { ok: true }); }
    if (url.startsWith('/health')) return send(res, 200, { status: 'ok' });
    send(res, 404, { message: 'no simulado' });
  });
}).listen(3999, () => console.log('mock backend :3999'));
