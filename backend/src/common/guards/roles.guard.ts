import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { GROUP_ADMIN_KEY, GroupAdminRule } from '../group-admin/group-admin.decorator';
import { isActiveGroupAdmin, RequestParts, resolveRequestGroup } from '../group-admin/group-admin-access';
import { DatabaseService } from '../../database.service';

const FORBIDDEN = 'No tienes permiso para acceder a este recurso';

type GuardRequest = RequestParts & {
    user?: { role?: string; sub?: string };
    groupAdmin?: { groupId: string; access: GroupAdminRule['access'] };
};

@Injectable()
export class RolesGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        private readonly db: DatabaseService,
    ) { }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (!requiredRoles || requiredRoles.length === 0) return true;

        const request = context.switchToHttp().getRequest<GuardRequest>();
        const { user } = request;
        if (user?.role && requiredRoles.includes(user.role)) return true;

        // Administrador de un grupo (docs/admin-de-grupo.md): una sesión de socio entra a
        // una ruta de admin solo si la ruta lo permite y todo lo que toca es de su grupo.
        const rule = this.reflector.get<GroupAdminRule | undefined>(GROUP_ADMIN_KEY, context.getHandler());
        if (!rule || !user || user.role !== 'user' || !requiredRoles.includes('admin')) {
            throw new ForbiddenException(FORBIDDEN);
        }
        const groupId = await resolveRequestGroup(this.db, request, rule.refs);
        if (!groupId || !user.sub || !(await isActiveGroupAdmin(this.db, groupId, user.sub))) {
            throw new ForbiddenException(FORBIDDEN);
        }
        request.groupAdmin = { groupId, access: rule.access };
        return true;
    }
}
