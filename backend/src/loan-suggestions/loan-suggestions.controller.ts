import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { LoanSuggestionsService } from './loan-suggestions.service';
import { LoanOffersService } from './loan-offers.service';
import { GroupAdmin, groupParam } from '../common/group-admin/group-admin.decorator';

export class SetLoanSuggestionsDto {
    @IsBoolean()
    enabled: boolean;

    @IsBoolean()
    test: boolean;
}

/**
 * Sugerencias de préstamo para llegar al umbral del cierre (docs/sugerencias-de-prestamo.md).
 * El socio solo ve lo suyo (siempre el `sub` del JWT) y las opciones de préstamo solo cuando
 * tiene la propuesta abierta de la ronda; la administración ve todo el grupo y la ronda.
 */
@Controller()
export class LoanSuggestionsController {
    constructor(
        private readonly suggestions: LoanSuggestionsService,
        private readonly offers: LoanOffersService,
    ) { }

    @Roles('user')
    @Get('loan-suggestions/mine/group/:group')
    async mine(@Param('group') group: string, @CurrentUser() user: AuthUser) {
        const view = await this.suggestions.getMemberView(user.sub, group);
        if (!view.member) return view;
        const groupRow = await this.suggestions.findGroup(group);
        const offer = await this.offers.openOfferFor(groupRow.id, user.sub);
        return {
            ...view,
            member: {
                ...view.member,
                // Solo quien tiene la pregunta abierta ve las opciones, las mismas que se le ofrecieron.
                options: offer ? offer.options : [],
                offer: offer ? { expiresAt: offer.expires_at } : null,
            },
        };
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('group'))
    @Get('loan-suggestions/group/:group')
    async forGroup(@Param('group') group: string) {
        const groupRow = await this.suggestions.findGroup(group);
        const round = await this.offers.roundOffers(groupRow, new Date());
        const view = await this.suggestions.getGroupView(group, new Set(round.offers.map((o) => o.user_id)));
        const byUser = new Map(round.offers.map((o) => [o.user_id, o]));
        const open = round.offers.find((o) => o.status === 'asked') ?? null;
        const nameOf = (userId: string | null) => view.members.find((m) => m.userId === userId)?.fullName ?? null;
        return {
            ...view,
            members: view.members.map((m) => {
                const o = byUser.get(m.userId);
                return {
                    ...m,
                    offer: o ? {
                        status: o.status, askedAt: o.asked_at, expiresAt: o.expires_at, closedAt: o.closed_at,
                        chosenOption: o.chosen_option, options: o.options, note: o.note,
                    } : null,
                };
            }),
            round: {
                period: round.period,
                mode: round.mode,
                open: open ? { userId: open.user_id, fullName: nameOf(open.user_id) ?? 'Socio', expiresAt: open.expires_at } : null,
                next: view.nextUserId ? { userId: view.nextUserId, fullName: nameOf(view.nextUserId) } : null,
                counts: {
                    asked: round.offers.length,
                    accepted: round.offers.filter((o) => o.status === 'accepted').length,
                    declined: round.offers.filter((o) => o.status === 'declined').length,
                    expired: round.offers.filter((o) => o.status === 'expired').length,
                },
            },
        };
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get('groups/:id/loan-suggestions')
    config(@Param('id') groupId: string) {
        return this.suggestions.getConfig(groupId);
    }

    @Roles('admin')
    @Put('groups/:id/loan-suggestions')
    setConfig(@Param('id') groupId: string, @Body() body: SetLoanSuggestionsDto, @CurrentUser() user: AuthUser) {
        return this.suggestions.setConfig(groupId, { enabled: body.enabled, test: body.test }, user?.sub);
    }
}
