import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../common/guards/roles.guard';
import { PersonalManagementController } from './personal-management.controller';
import { PersonalManagementService } from './personal-management.service';
import { PersonalInterestService } from './personal-interest.service';
import { PersonalPlansService } from './personal-plans.service';

describe('PersonalManagementController access', () => {
  const service = { getDashboard: jest.fn() };
  const controller = new PersonalManagementController(
    service as unknown as PersonalManagementService,
    {} as unknown as PersonalInterestService,
    {} as unknown as PersonalPlansService,
  );
  const guard = new RolesGuard(new Reflector());
  const context = (handler: Function, role: string) =>
    ({
      getHandler: () => handler,
      getClass: () => PersonalManagementController,
      switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
    }) as unknown as ExecutionContext;

  beforeEach(() => service.getDashboard.mockReset());

  it('allows a user to read only their own dashboard', () => {
    expect(guard.canActivate(context(controller.myDashboard, 'user'))).toBe(
      true,
    );
    void controller.myDashboard({ sub: 'owner', role: 'user' }, '2026-10');
    expect(service.getDashboard).toHaveBeenCalledWith('owner', '2026-10');
  });

  it('keeps arbitrary profile reads and mutations restricted to admins', () => {
    expect(() =>
      guard.canActivate(context(controller.dashboard, 'user')),
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(context(controller.confirmObligation, 'user')),
    ).toThrow(ForbiddenException);
    expect(guard.canActivate(context(controller.dashboard, 'admin'))).toBe(
      true,
    );
  });
});
