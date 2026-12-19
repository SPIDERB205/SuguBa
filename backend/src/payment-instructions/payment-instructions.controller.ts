import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Patch,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ROLES_KEY, RolesGuard } from '../common/guards/roles.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequestUser } from '../common/types/request-user.type';
import { hasPermission, PERMISSIONS } from '../lib/permissions';
import { PaymentInstructionsService } from './payment-instructions.service';

const updateSchema = z.object({
  orangePhone: z.string().regex(/^\d{8,15}$/),
  moovPhone: z.string().regex(/^\d{8,15}$/),
  wavePhone: z.string().max(15).regex(/^\d{8,15}$/).or(z.literal('')),
  orangeHolderName: z.string().max(120),
  moovHolderName: z.string().max(120),
  waveHolderName: z.string().max(120),
  orangeEnabled: z.boolean(),
  moovEnabled: z.boolean(),
  waveEnabled: z.boolean(),
  instructions: z.string().min(10).max(1000),
  reason: z.string().trim().min(5).max(500),
});

@Controller('payment-instructions')
export class PaymentInstructionsController {
  constructor(private readonly service: PaymentInstructionsService) {}

  @Get('public')
  getPublicInstructions() {
    return this.service.getPublicInstructions();
  }

  @Get('admin')
  @SetMetadata(ROLES_KEY, [Role.ADMIN])
  @UseGuards(JwtAuthGuard, RolesGuard)
  getAdminSettings(@CurrentUser() user: RequestUser) {
    this.assertCanManage(user);
    return this.service.getAdminSettings();
  }

  @Patch('admin')
  @SetMetadata(ROLES_KEY, [Role.ADMIN])
  @UseGuards(JwtAuthGuard, RolesGuard)
  update(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(updateSchema)) body: z.infer<typeof updateSchema>,
  ) {
    this.assertCanManage(user);
    return this.service.updateSettings(body, user);
  }

  private assertCanManage(user: RequestUser) {
    if (!hasPermission(user, PERMISSIONS.payments.manage_instructions)) {
      throw new ForbiddenException('Permission manquante pour gérer les instructions de paiement.');
    }
  }
}
