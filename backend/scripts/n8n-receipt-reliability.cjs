const fs = require('node:fs');

function patchWorkflow(workflow) {
  const result = structuredClone(workflow);
  for (const node of result.nodes) {
    if (['Extraer Cedula','Detectar Comprobante','Detectar Texto Suelto'].includes(node.name)) {
      node.parameters.jsCode = "const incomingBody = $input.item.json.body || $input.item.json;\nconst incomingData = Array.isArray(incomingBody.data) ? incomingBody.data[0] : incomingBody.data || incomingBody;\nif (incomingData.key?.fromMe || incomingData.fromMe) return null;\n" + node.parameters.jsCode;
    }
    if (['Descifrar Imagen','Enviar a Backend','Enviar Texto a Backend'].includes(node.name)) {
      node.retryOnFail=true; node.maxTries=3; node.waitBetweenTries=2000;
      node.parameters.options={...node.parameters.options,timeout:25000};
    }
  }
  const base=result.nodes.find(node=>node.name==='Enviar Texto a Backend');
  if (!base) throw new Error('Falta el nodo autenticado que entrega mensajes al backend');
  result.nodes=result.nodes.filter(node=>!['Detectar Estado de Entrega','Guardar Estado de Entrega'].includes(node.name));
  const code=`const body=$input.item.json.body||$input.item.json;
if(String(body.event||'').toUpperCase().replace(/\\./g,'_')!=='MESSAGES_UPDATE') return [];
const records=Array.isArray(body.data)?body.data:[body.data||body];
const statuses={0:'ERROR',1:'PENDING',2:'SERVER_ACK',3:'DELIVERY_ACK',4:'READ',5:'PLAYED'};
return records.filter(row=>row.fromMe!==false&&row.key?.fromMe!==false).map(row=>{
  const messageId=row.keyId||row.key?.id||row.id;
  const raw=row.status??row.update?.status;
  const status=typeof raw==='number'?statuses[raw]:raw;
  return messageId&&['SERVER_ACK','DELIVERY_ACK','READ','PLAYED','ERROR','PENDING'].includes(status)?{json:{messageId,status}}:null;
}).filter(Boolean);`;
  result.nodes.push({id:'soma-delivery-status-detector',name:'Detectar Estado de Entrega',type:'n8n-nodes-base.code',typeVersion:2,position:[500,700],parameters:{jsCode:code}});
  const send=structuredClone(base);
  send.id='soma-delivery-status-backend';send.name='Guardar Estado de Entrega';send.position=[750,700];
  send.parameters.url=send.parameters.url.replace('whatsapp-text','whatsapp-status');
  send.parameters.jsonBody='={{ JSON.stringify($json) }}';
  // Standardize body to JSON while retaining the existing authenticated header.
  send.parameters.sendBody=true;send.parameters.specifyBody='json';send.parameters.contentType='json';
  delete send.parameters.bodyParameters;
  send.retryOnFail=true;send.maxTries=3;send.waitBetweenTries=2000;
  send.parameters.options={...send.parameters.options,timeout:25000};
  result.nodes.push(send);
  const webhook=result.nodes.find(node=>node.type==='n8n-nodes-base.webhook');
  if(!webhook)throw new Error('Falta el webhook de WhatsApp');
  const outputs=result.connections[webhook.name].main[0];
  result.connections[webhook.name].main[0]=outputs.filter(node=>node.node!=='Detectar Estado de Entrega');
  result.connections[webhook.name].main[0].push({node:'Detectar Estado de Entrega',type:'main',index:0});
  result.connections['Detectar Estado de Entrega']={main:[[{node:'Guardar Estado de Entrega',type:'main',index:0}]]};
  return result;
}
module.exports={patchWorkflow};
if(require.main===module) {
  const [source,destination]=process.argv.slice(2);
  if(!source||!destination)throw new Error('Uso: node scripts/n8n-receipt-reliability.cjs <backup.json> <patched.json>');
  const input=JSON.parse(fs.readFileSync(source,'utf8'));
  fs.writeFileSync(destination,JSON.stringify(Array.isArray(input)?input.map(patchWorkflow):patchWorkflow(input)),{mode:0o600});
}
