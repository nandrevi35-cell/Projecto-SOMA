import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { FamiliesService } from './families.service';
import { GuarantorChargeDto, SaveRelationshipDto, SaveRelationshipsBatchDto, SetGuarantorDto } from './dto/families.dto';
import { GroupAdmin, groupParam } from '../common/group-admin/group-admin.decorator';

/** Familias, avisos y avales (docs/familias-y-avales.md). Todo es del administrador. */
@Controller()
export class FamiliesController {
    constructor(private readonly families: FamiliesService) { }

    @Roles('admin')
    @Get('families')
    list() {
        return this.families.listFamilies();
    }

    @Roles('admin')
    @Post('families/relationships')
    save(@Body() dto: SaveRelationshipDto, @CurrentUser() user: AuthUser) {
        return this.families.saveRelationship(dto, user.sub);
    }

    @Roles('admin')
    @Post('families/relationships/batch')
    saveMany(@Body() dto: SaveRelationshipsBatchDto, @CurrentUser() user: AuthUser) {
        return this.families.saveRelationships(dto.items, user.sub);
    }

    @Roles('admin')
    @Delete('families/relationships/:id')
    remove(@Param('id', ParseUUIDPipe) id: string) {
        return this.families.deleteRelationship(id);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('id'))
    @Get('groups/:id/responsibilities')
    responsibilities(@Param('id') id: string) {
        return this.families.getGroupResponsibilities(id);
    }

    @Roles('admin')
    @Post('groups/:id/members/:userId/guarantor')
    setGuarantor(@Param('id') id: string, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: SetGuarantorDto, @CurrentUser() user: AuthUser) {
        return this.families.setGuarantor(id, userId, dto.guarantorId ?? null, user.sub);
    }

    @Roles('admin')
    @Post('groups/:id/members/:userId/guarantor-charge')
    guarantorCharge(@Param('id') id: string, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: GuarantorChargeDto, @CurrentUser() user: AuthUser) {
        return this.families.guarantorCharge(id, userId, user.sub, dto.preview === true);
    }
}
