import {
  Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards, Post, UploadedFile, UseInterceptors, BadRequestException, StreamableFile,
} from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { mkdirSync, existsSync, createReadStream, readFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DriversService } from './drivers.service';

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.nativeEnum(UserStatus).optional(),
});
const availabilitySchema = z.object({ available: z.boolean() });
const driverDocumentTypes = ['IDENTITY_CARD', 'DRIVING_LICENSE', 'PROFILE_PHOTO', 'PROOF_OF_ADDRESS', 'VEHICLE_DOCUMENT', 'OTHER'] as const;
interface UploadedDriverDocumentFile { path: string; originalname: string; filename: string; mimetype: string; size: number; }
const locationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
});

@Controller('drivers')
@UseGuards(JwtAuthGuard)
export class DriversController {
  constructor(private readonly driversService: DriversService) {}

  @Get()
  list(
    @CurrentUser() user: RequestUser,
    @Query(new ZodValidationPipe(listSchema)) query: z.infer<typeof listSchema>,
  ) {
    return this.driversService.list(user, query);
  }

  @Get('available-for-assignment')
  listAvailableForAssignment(@CurrentUser() user: RequestUser) {
    return this.driversService.listAvailableForAssignment(user);
  }

  @Get(':id')
  findOne(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.driversService.findOne(user, id);
  }

  @Patch(':id/status')
  setAdminStatus(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({
      status: z.enum(['ACTIVE', 'SUSPENDED']),
      reason: z.string().trim().min(5).max(500),
    }))) body: { status: UserStatus; reason: string },
  ) {
    return this.driversService.setAdminStatus(user, id, body.status, body.reason);
  }

  @Patch(':id/availability')
  setAdminAvailability(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({
      available: z.boolean(),
      reason: z.string().trim().min(5).max(500),
    }))) body: { available: boolean; reason: string },
  ) {
    return this.driversService.setAdminAvailability(user, id, body.available, body.reason);
  }

  @Get('me/documents')
  listMyDocuments(@CurrentUser() user: RequestUser) {
    return this.driversService.listDocuments(user, user.id);
  }

  @Post('me/documents')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: (_req, _file, callback) => {
        const directory = join(process.cwd(), 'private-uploads', 'driver-documents');
        if (!existsSync(directory)) mkdirSync(directory, { recursive: true });
        callback(null, directory);
      },
      filename: (_req, _file, callback) => callback(null, randomUUID()),
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => {
      const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
      callback(allowed.includes(file.mimetype) ? null : new BadRequestException('Formats acceptés : PDF, JPG et PNG.'), allowed.includes(file.mimetype));
    },
  }))
  async uploadMyDocument(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: UploadedDriverDocumentFile,
    @Body('type') type: string,
  ) {
    if (!file) throw new BadRequestException('Veuillez sélectionner un document.');
    const bytes = readFileSync(file.path);
    const validPdf = file.mimetype === 'application/pdf' && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
    const validJpeg = file.mimetype === 'image/jpeg' && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const validPng = file.mimetype === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (!validPdf && !validJpeg && !validPng) {
      unlinkSync(file.path);
      throw new BadRequestException('Le contenu du fichier ne correspond pas à un PDF, JPG ou PNG valide.');
    }
    try {
      return await this.driversService.addDocument(user, user.id, file, type);
    } catch (error) {
      if (existsSync(file.path)) unlinkSync(file.path);
      throw error;
    }
  }

  @Get(':id/documents')
  listDocuments(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.driversService.listDocuments(user, id);
  }

  @Get(':id/documents/:documentId/file')
  async downloadDocument(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    const document = await this.driversService.getDocumentFile(user, id, documentId);
    const filePath = join(process.cwd(), 'private-uploads', 'driver-documents', document.storedName);
    return new StreamableFile(createReadStream(filePath), {
      type: document.mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(document.originalName)}`,
    });
  }

  @Patch(':id/documents/:documentId/review')
  reviewDocument(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body(new ZodValidationPipe(z.object({
      status: z.enum(['APPROVED', 'REJECTED']),
      note: z.string().trim().max(500).optional(),
    }))) body: { status: 'APPROVED' | 'REJECTED'; note?: string },
  ) {
    return this.driversService.reviewDocument(user, id, documentId, body.status, body.note);
  }

  @Patch('me/availability')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  setAvailability(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(availabilitySchema)) body: z.infer<typeof availabilitySchema>,
  ) {
    return this.driversService.setAvailability(user, body.available);
  }

  @Patch('me/location')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  updateLocation(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(locationSchema)) body: z.infer<typeof locationSchema>,
  ) {
    return this.driversService.updateLocation(user, body.latitude, body.longitude);
  }
}
