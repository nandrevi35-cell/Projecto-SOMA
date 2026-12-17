import { mobileGateway } from '@/lib/mobileGateway';

type Context = { params: Promise<{ path: string[] }> };
export async function GET(request: Request, context: Context) {
  return mobileGateway(request, (await context.params).path);
}
export async function POST(request: Request, context: Context) {
  return mobileGateway(request, (await context.params).path);
}
export async function PUT(request: Request, context: Context) {
  return mobileGateway(request, (await context.params).path);
}
// Cancelar una solicitud del perfil (docs/perfil.md).
export async function DELETE(request: Request, context: Context) {
  return mobileGateway(request, (await context.params).path);
}
