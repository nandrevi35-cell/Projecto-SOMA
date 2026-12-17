import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../common/guards/roles.guard';
import { PersonalManagementController } from './personal-management.controller';
import { PersonalManagementService } from './personal-management.service';
import { PersonalInterestService } from './personal-interest.service';
import { PersonalPlansService } from './personal-plans.service';
import { resolvePersonalOwner } from './owner-id.decorator';
import { PersonalGoalsService } from './personal-goals.service';

describe('PersonalManagementController access', () => {
  const service = { getDashboard: jest.fn() };
  const controller = new PersonalManagementController(
    service as unknown as PersonalManagementService,
    {} as unknown as PersonalInterestService,
    {} as unknown as PersonalPlansService,
    {} as unknown as PersonalGoalsService,
  );
  const guard = new RolesGuard(new Reflector(), { query: jest.fn() } as never);
  const context = (handler: Function, role: string) =>
    ({
      getHandler: () => handler,
      getClass: () => PersonalManagementController,
      switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
    }) as unknown as ExecutionContext;

  beforeEach(() => service.getDashboard.mockReset());

  it('allows a user to read only their own dashboard', async () => {
    await expect(guard.canActivate(context(controller.myDashboard, 'user'))).resolves.toBe(
      true,
    );
    void controller.myDashboard({ sub: 'owner', role: 'user' }, '2026-10');
    expect(service.getDashboard).toHaveBeenCalledWith('owner', '2026-10');
  });

  it('lets a user manage only their own profile; enabling, removing and holidays stay admin-only', async () => {
    const handler = (name: keyof PersonalManagementController) =>
      Reflect.get(PersonalManagementController.prototype, name) as (...args: unknown[]) => unknown;
    for (const name of ['dashboard', 'confirmObligation', 'transaction', 'updateInterest', 'holidays'] as const) {
      await expect(guard.canActivate(context(handler(name), 'user'))).resolves.toBe(true);
    }
    for (const name of ['list', 'createProfile', 'removeProfile', 'addHoliday', 'removeHoliday'] as const) {
      await expect(guard.canActivate(context(handler(name), 'user'))).rejects.toThrow(ForbiddenException);
      await expect(guard.canActivate(context(handler(name), 'admin'))).resolves.toBe(true);
    }
  });

  it('resolves the owner: me/own id for a user, any id for the admin, never someone else', () => {
    const user = { sub: 'owner', role: 'user' as const };
    expect(resolvePersonalOwner(user, 'me')).toBe('owner');
    expect(resolvePersonalOwner(user, 'owner')).toBe('owner');
    expect(() => resolvePersonalOwner(user, 'other')).toThrow(ForbiddenException);
    expect(resolvePersonalOwner({ sub: 'admin', role: 'admin' }, 'other')).toBe('other');
    expect(() => resolvePersonalOwner(undefined, 'me')).toThrow(ForbiddenException);
  });
});
