import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { createReadStream } from 'fs';
import { resolve, sep } from 'path';
import type { Response } from 'express';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { ReceiptReviewService } from './receipt-review.service';
import { DismissIntakeDto } from './dto/dismiss-intake.dto';
import { ReviewDiagnosisDto } from './dto/review-diagnosis.dto';
import { ShadowModeService } from './shadow-mode.service';
import { GroupAdmin, entityParam, groupParam } from '../common/group-admin/group-admin.decorator';

const RECEIPTS_STORAGE_PATH = resolve(process.env.RECEIPTS_STORAGE_PATH || '/app/storage/receipts');

const SAFE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function safeImageType(mimetype: string | null | undefined): string {
    const type = String(mimetype || '').toLowerCase().split(';')[0].trim();
    if (type === 'image/jpg') return 'image/jpeg';
    return SAFE_IMAGE_TYPES.has(type) ? type : 'application/octet-stream';
}

@Controller('receipt-review')
export class ReceiptReviewController {
    constructor(
        private readonly receiptReviewService: ReceiptReviewService,
        private readonly shadowModeService: ShadowModeService,
    ) { }

    @Roles('admin')
    @Get('pending')
    async listPending(@Query('limit') limit?: string) {
        const parsedLimit = Math.min(Number(limit) || 50, 200);
        return this.receiptReviewService.listRecent(parsedLimit);
    }

    @Roles('admin')
    @Get('health')
    async health() {
        return this.receiptReviewService.getHealthMetrics();
    }

    @Roles('admin')
    @Get('calibration')
    async calibration(@Query('days') days?: string) {
        return this.receiptReviewService.getCalibration(Number(days) || 90);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('pending-for-group/:groupId')
    async pendingForGroup(@Param('groupId') groupId: string) {
        return this.receiptReviewService.listPendingForGroup(groupId);
    }

    @Roles('admin')
    @GroupAdmin('read', groupParam('groupId'))
    @Get('pending-for-member/:groupId/:userId')
    async pendingForMember(@Param('groupId') groupId: string, @Param('userId') userId: string) {
        return this.receiptReviewService.getPendingForMember(groupId, userId);
    }

    @Roles('admin')
    @Patch(':intakeId/diagnosis')
    async reviewDiagnosis(
        @Param('intakeId') intakeId: string,
        @Body() dto: ReviewDiagnosisDto,
        @CurrentUser() currentUser: AuthUser,
    ) {
        const reviewed = await this.receiptReviewService.reviewDiagnosis(intakeId, currentUser.sub, dto.cause, dto.note || '');
        if (!reviewed) throw new BadRequestException('Comprobante no encontrado o sin diagnóstico');
        return { success: true };
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('intake', 'intakeId'))
    @Patch(':intakeId/dismiss')
    async dismiss(
        @Param('intakeId') intakeId: string,
        @Body() dto: DismissIntakeDto,
        @CurrentUser() currentUser: AuthUser,
    ) {
        const dismissed = await this.receiptReviewService.dismissIntake(intakeId, currentUser.sub, dto.reason || 'Sin motivo especificado');
        if (!dismissed) {
            throw new BadRequestException('El comprobante ya fue procesado o descartado, no se puede descartar de nuevo');
        }
        return { success: true };
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('intake', 'intakeId'))
    @Post(':intakeId/retry-processing')
    async retryProcessing(@Param('intakeId') intakeId: string) {
        if (!await this.receiptReviewService.canRetryProcessing(intakeId)) {
            throw new BadRequestException('Solo se puede reintentar un comprobante sin pago ni descarte');
        }
        await this.shadowModeService.processIntake(intakeId, true);
        return { success: true };
    }

    @Roles('admin')
    @GroupAdmin('write', entityParam('intake', 'intakeId'))
    @Post(':intakeId/reprocess')
    async reprocess(@Param('intakeId') intakeId: string) {
        return this.receiptReviewService.retryAutoApply(intakeId);
    }

    @Roles('admin')
    @GroupAdmin('read', entityParam('intake', 'intakeId'))
    @Get(':intakeId/image')
    async getImage(@Param('intakeId') intakeId: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
        const { imagePath, mimetype } = await this.receiptReviewService.getImagePath(intakeId);

        // Defensa en profundidad: image_path lo genera nuestro propio código de ingesta,
        // nunca el usuario directamente, pero igual se verifica que resuelva dentro del
        // volumen de comprobantes antes de abrirlo.
        const resolvedPath = resolve(imagePath);
        if (!resolvedPath.startsWith(RECEIPTS_STORAGE_PATH + sep)) {
            throw new Error('Ruta de imagen fuera del volumen de comprobantes');
        }

        // El mimetype lo declara quien envía el WhatsApp: solo se sirve como imagen si es una
        // imagen conocida. Un «comprobante» con text/html se abría como página en la sesión
        // del admin si alguien abría su URL directamente.
        res.set({
            'Content-Type': safeImageType(mimetype),
            'Content-Disposition': 'inline',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; sandbox",
        });
        return new StreamableFile(createReadStream(resolvedPath));
    }
}
