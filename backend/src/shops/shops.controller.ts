import {
  Body,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  StreamableFile,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  ForbiddenException,
  ParseUUIDPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequireRoles } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { ShopsService } from './shops.service';
import { CreateShopDto } from './dto/create-shop.dto';
import { UpdateShopDto } from './dto/update-shop.dto';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { createShopSchema, updateShopSchema, shopListQuerySchema, paginationSchema } from '../common/validation/schemas';
import { createShopMemberSchema, updateShopMemberSchema } from '../common/validation/schemas';
import { CreateShopMemberDto, UpdateShopMemberDto } from './dto/shop-member.dto';
import { hasPermission, PERMISSIONS } from '../lib/permissions';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { mkdirSync, existsSync, createReadStream, readFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import { z } from 'zod';

// Minimal Multer upload shape used by this controller; avoids relying on
// the optional Express.Multer namespace augmentation during CI compilation.
interface UploadedShopDocumentFile {
  path: string;
  originalname: string;
  filename: string;
  mimetype: string;
  size: number;
}

const notificationConsentSchema = z.object({
  externalNotificationsConsent: z.boolean(),
});

@Controller('shops')
@UseGuards(JwtAuthGuard)
export class ShopsController {
  constructor(private readonly shopsService: ShopsService) {}

  @Get('me')
  @RequireRoles(Role.MERCHANT)
  async getMyShop(@CurrentUser() user: RequestUser) {
    return this.shopsService.findByUserId(user.id);
  }

  @Get()
  @RequireRoles(Role.ADMIN, Role.MERCHANT, Role.CLIENT)
  async list(
    @Query(new ZodValidationPipe(shopListQuerySchema)) query: any,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.shopsService.list(query, user);
  }

  @Post()
  @RequireRoles(Role.ADMIN)
  async create(@CurrentUser() user: RequestUser, @Body(new ZodValidationPipe(createShopSchema)) dto: CreateShopDto) {
    if (!hasPermission(user, PERMISSIONS.shops.add_shop)) throw new ForbiddenException('Permission manquante pour créer une boutique.');
    const ownerId = dto.ownerId;
    if (!ownerId) {
      throw new ForbiddenException('Le propriétaire de la boutique est requis.');
    }
    return this.shopsService.create(ownerId, dto);
  }

  @Get(':shopId/members')
  async listMembers(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
  ) {
    return this.shopsService.listMembers(user, shopId);
  }

  @Get(':shopId/stock-alerts')
  stockAlerts(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Query(new ZodValidationPipe(paginationSchema)) query: { page: number; limit: number },
  ) {
    return this.shopsService.stockAlerts(user, shopId, query.page, query.limit);
  }

  @Get(':shopId/profile')
  managementProfile(@CurrentUser() user: RequestUser, @Param('shopId', ParseUUIDPipe) shopId: string) {
    return this.shopsService.managementProfile(user, shopId);
  }

  @Patch(':shopId/notification-preferences')
  updateNotificationConsent(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Body(new ZodValidationPipe(notificationConsentSchema))
    body: { externalNotificationsConsent: boolean },
  ) {
    return this.shopsService.updateNotificationConsent(
      user,
      shopId,
      body.externalNotificationsConsent,
    );
  }

  @Post(':shopId/members')
  async addMember(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Body(new ZodValidationPipe(createShopMemberSchema)) dto: CreateShopMemberDto,
  ) {
    return this.shopsService.addMember(user, shopId, dto);
  }

  @Patch(':shopId/members/:memberId')
  async updateMember(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body(new ZodValidationPipe(updateShopMemberSchema)) dto: UpdateShopMemberDto,
  ) {
    return this.shopsService.updateMember(user, shopId, memberId, dto);
  }

  @Delete(':shopId/members/:memberId')
  async removeMember(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.shopsService.removeMember(user, shopId, memberId);
  }


  @Get(':shopId/documents')
  async listDocuments(@CurrentUser() user: RequestUser, @Param('shopId', ParseUUIDPipe) shopId: string) {
    return this.shopsService.listDocuments(user, shopId);
  }

  @Post(':shopId/documents')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: (req, file, callback) => {
        const directory = join(process.cwd(), 'private-uploads', 'shop-documents');
        if (!existsSync(directory)) mkdirSync(directory, { recursive: true });
        callback(null, directory);
      },
      filename: (req, file, callback) => callback(null, randomUUID()),
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
      const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
      callback(allowed.includes(file.mimetype) ? null : new BadRequestException('Formats acceptés : PDF, JPG et PNG.'), allowed.includes(file.mimetype));
    },
  }))
  async uploadDocument(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @UploadedFile() file: UploadedShopDocumentFile,
    @Body('type') type: string,
  ) {
    if (!file) throw new BadRequestException('Veuillez sélectionner un document.');
    const bytes = readFileSync(file.path);
    const validPdf = file.mimetype === 'application/pdf' && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
    const validJpeg = file.mimetype === 'image/jpeg' && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const validPng = file.mimetype === 'image/png' && bytes.subarray(0, 8).equals(pngSignature);
    if (!validPdf && !validJpeg && !validPng) {
      unlinkSync(file.path);
      throw new BadRequestException('Le contenu du fichier ne correspond pas à un PDF, JPG ou PNG valide.');
    }
    return this.shopsService.addDocument(user, shopId, file, type);
  }

  @Get(':shopId/documents/:documentId/file')
  async downloadDocument(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    const document = await this.shopsService.getDocumentFile(user, shopId, documentId);
    const filePath = join(process.cwd(), 'private-uploads', 'shop-documents', document.storedName);
    return new StreamableFile(createReadStream(filePath), {
      type: document.mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(document.originalName)}`,
    });
  }

  @Patch(':shopId/documents/:documentId/review')
  async reviewDocument(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() body: { status: 'APPROVED' | 'REJECTED'; note?: string },
  ) {
    if (!['APPROVED', 'REJECTED'].includes(body.status)) throw new BadRequestException('Décision invalide.');
    return this.shopsService.reviewDocument(user, shopId, documentId, body.status, body.note);
  }

  @Patch(':shopId/notification-preferences')
  async updateNotificationPreferences(
    @CurrentUser() user: RequestUser,
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Body() body: { externalNotificationsConsent?: boolean },
  ) {
    if (typeof body?.externalNotificationsConsent !== 'boolean') {
      throw new BadRequestException('Veuillez préciser explicitement votre choix de consentement.');
    }
    return this.shopsService.updateNotificationPreferences(user, shopId, body.externalNotificationsConsent);
  }

  @Post(':shopId/test-email')
  @RequireRoles(Role.ADMIN)
  async sendTestEmail(@CurrentUser() user: RequestUser, @Param('shopId', ParseUUIDPipe) shopId: string) {
    if (!hasPermission(user, PERMISSIONS.shops.change_shop)) {
      throw new ForbiddenException('Permission manquante pour envoyer un e-mail de test.');
    }
    return this.shopsService.sendTestEmail(shopId);
  }

  @Get(':id')
  @RequireRoles(Role.ADMIN, Role.MERCHANT, Role.CLIENT)
  async getOne(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.shopsService.findById(user, id);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateShopSchema)) dto: UpdateShopDto,
  ) {
    return this.shopsService.update(user, id, dto);
  }

  @Delete(':id')
  @RequireRoles(Role.ADMIN)
  async remove(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    if (!hasPermission(user, PERMISSIONS.shops.change_shop) || !hasPermission(user, PERMISSIONS.shops.verify_shop)) {
      throw new ForbiddenException('Permissions manquantes pour désactiver une boutique vérifiée.');
    }
    return this.shopsService.deactivate(id);
  }
}
