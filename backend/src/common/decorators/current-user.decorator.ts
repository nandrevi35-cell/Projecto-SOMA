import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface AuthUser {
    sub: string;
    sid?: string;
    role: 'admin' | 'user';
}

/** Extrae el usuario autenticado (payload del JWT) inyectado por JwtAuthGuard. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
});
