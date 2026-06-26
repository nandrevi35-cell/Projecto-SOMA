import { Controller, Get, Query } from '@nestjs/common';
import { HumanizationService } from './humanization.service';
import { Public } from '../common/decorators/public.decorator';

@Controller('humanization')
export class HumanizationController {
    constructor(private readonly humanService: HumanizationService) { }

    // Llamado por el workflow de n8n vía red interna de Docker (sin JWT propio).
    @Public()
    @Get('verification')
    getVerification(
        @Query('name') firstName: string,
        @Query('lastName') lastName: string,
        @Query('status') status: string
    ) {
        // Normalize
        const userData = {
            firstName: firstName || 'Usuario',
            lastName: lastName || ''
        };

        if (status === 'verified') {
            return this.humanService.getResponse('verified', userData);
        }
        if (status === 'not_found') {
            return this.humanService.getResponse('notfound', userData);
        }

        // Default: new verification
        return this.humanService.getResponse('success', userData);
    }

    @Public()
    @Get('approval')
    getApproval(
        @Query('name') firstName: string,
        @Query('lastName') lastName: string
    ) {
        const userData = {
            firstName: firstName || 'Usuario',
            lastName: lastName || ''
        };

        return this.humanService.getResponse('approval', userData);
    }
}
