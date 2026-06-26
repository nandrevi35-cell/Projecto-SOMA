import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';

/** Restringe una ruta a uno o más roles (ej. @Roles('admin')). Requiere JwtAuthGuard activo. */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
