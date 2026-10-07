import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
type WorkflowNode = {
  name: string;
  retryOnFail?: boolean;
  parameters: {
    jsCode: string;
    url: string;
    headerParameters: unknown;
    options: { timeout: number };
  };
};
const { patchWorkflow } = createRequire(__filename)(
  '../../scripts/n8n-receipt-reliability.cjs',
) as { patchWorkflow: (workflow: unknown) => { nodes: WorkflowNode[] } };

it('keeps webhook authentication and adds status updates without consuming outgoing messages as receipts', () => {
  const workflow = {
    nodes: [
      { name: 'Webhook', type: 'n8n-nodes-base.webhook' },
      {
        name: 'Detectar Comprobante',
        parameters: { jsCode: 'return {json:{}};' },
      },
      {
        name: 'Enviar Texto a Backend',
        parameters: {
          url: 'http://backend/webhooks/whatsapp-text',
          headerParameters: {
            parameters: [{ name: 'x-webhook-secret', value: 'test-only' }],
          },
          options: {},
        },
      },
    ],
    connections: {
      Webhook: {
        main: [[{ node: 'Detectar Comprobante', type: 'main', index: 0 }]],
      },
    },
  };
  const patched = patchWorkflow(workflow);
  const receipt = patched.nodes.find(
    (row) => row.name === 'Detectar Comprobante',
  );
  const status = patched.nodes.find(
    (row) => row.name === 'Guardar Estado de Entrega',
  );
  expect(receipt!.parameters.jsCode).toContain('return null');
  expect(status!.parameters.url).toBe(
    'http://backend/webhooks/whatsapp-status',
  );
  expect(status!.parameters.headerParameters).toEqual(
    workflow.nodes[2].parameters.headerParameters,
  );
  expect(status!.parameters.options.timeout).toBe(25000);
  expect(status!.retryOnFail).toBe(true);
});
it('normalizes batched numeric or text delivery updates into one authenticated request per provider message', () => {
  const workflow = {
    nodes: [
      { name: 'Webhook', type: 'n8n-nodes-base.webhook' },
      {
        name: 'Enviar Texto a Backend',
        parameters: { url: 'http://backend/webhooks/whatsapp-text' },
      },
    ],
    connections: { Webhook: { main: [[]] } },
  };
  const patched = patchWorkflow(workflow);
  const code = patched.nodes.find(
    (row) => row.name === 'Detectar Estado de Entrega',
  )!.parameters.jsCode;
  const run = (input: unknown): unknown =>
    runInNewContext('(()=>{' + code + '})()', { $input: input }) as unknown;
  expect(
    run({
      item: {
        json: {
          body: {
            event: 'messages.update',
            data: [
              { keyId: 'msg-1', fromMe: true, status: 3 },
              { keyId: 'msg-2', status: 'READ' },
              { keyId: 'incoming', fromMe: false, status: 4 },
            ],
          },
        },
      },
    }),
  ).toEqual([
    { json: { messageId: 'msg-1', status: 'DELIVERY_ACK' } },
    { json: { messageId: 'msg-2', status: 'READ' } },
  ]);
});
