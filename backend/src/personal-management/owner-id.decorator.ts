import { createParamDecorator, ExecutionContext, ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../common/decorators/current-user.decorator';

/**
 * Dueño de la gestión personal de una ruta `:userId`. El admin maneja la de cualquiera;
 * un usuario solo la suya: `me` (o su propio id) se resuelve a su `sub`, y cualquier
 * otro id se rechaza aquí, antes de llegar al servicio.
 */
export function resolvePersonalOwner(user: AuthUser | undefined, requested: string | undefined): string {
    if (!user) throw new ForbiddenException('Sesión inválida');
    const target = !requested || requested === 'me' ? user.sub : requested;
    if (user.role !== 'admin' && target !== user.sub) {
        throw new ForbiddenException('Solo puedes ver y manejar tu propia gestión personal');
    }
    return target;
}

export const PersonalOwner = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<{ user?: AuthUser; params?: Record<string, string> }>();
    return resolvePersonalOwner(request.user, request.params?.userId);
});
