import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ExpenseCategory, ExpensePaymentMethod, ExpenseStatus } from '@prisma/client';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { randomUUID } from 'crypto';
import { StreamableFile } from '@nestjs/common';
import { join } from 'path';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequestUser } from '../common/types/request-user.type';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ExpensesService } from './expenses.service';
import { hasPermission, PERMISSIONS } from '../lib/permissions';

const createSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(3000).optional(),
  category: z.nativeEnum(ExpenseCategory),
  amount: z.coerce.number().int().positive().max(999999999999),
  vendor: z.string().trim().max(160).optional(),
  reference: z.string().trim().max(120).optional(),
  expenseDate: z.string().datetime({ offset: true }),
});
const noteSchema = z.object({ comment: z.string().trim().max(1000).optional() });
const rejectSchema = z.object({ reason: z.string().trim().min(3).max(1000) });
const paySchema = z.object({ method: z.nativeEnum(ExpensePaymentMethod), paymentReference: z.string().trim().min(2).max(160) });

type UploadFile = { mimetype: string; originalname: string; size: number; buffer: Buffer };
const allowedMime = ['application/pdf', 'image/jpeg', 'image/png'];
function validSignature(file: UploadFile) {
  if (file.mimetype === 'application/pdf') return file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (file.mimetype === 'image/jpeg') return file.buffer.length >= 3 && file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  if (file.mimetype === 'image/png') return file.buffer.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  return false;
}

@Controller('admin/expenses')
@UseGuards(JwtAuthGuard)
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}
  private assertFinance(user: RequestUser, permission: string) { if (!hasPermission(user, permission)) throw new ForbiddenException(`Permission requise: ${permission}`); }

  @Get('dashboard')
  dashboard(@CurrentUser() user: RequestUser) { this.assertFinance(user, PERMISSIONS.finance.expenses_view); return this.expenses.dashboard(); }

  @Get()
  list(@CurrentUser() user: RequestUser, @Query() query: Record<string,string|undefined>) {
    this.assertFinance(user, PERMISSIONS.finance.expenses_view);
    const page = query.page === undefined ? 1 : Number(query.page), limit = query.limit === undefined ? 20 : Number(query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('Pagination invalide.');
    const status = query.status as ExpenseStatus | undefined, category = query.category as ExpenseCategory | undefined;
    if (status && !Object.values(ExpenseStatus).includes(status)) throw new BadRequestException('Statut de dépense invalide.');
    if (category && !Object.values(ExpenseCategory).includes(category)) throw new BadRequestException('Catégorie invalide.');
    const from = query.from ? new Date(query.from) : undefined, to = query.to ? new Date(query.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new BadRequestException('Période de dates invalide.');
    return this.expenses.list({ page, limit, status, category, from, to, q: query.q?.trim().slice(0,120) || undefined });
  }

  @Get(':id')
  detail(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) { this.assertFinance(user, PERMISSIONS.finance.expenses_view); return this.expenses.findOne(id); }

  @Post()
  create(@CurrentUser() user: RequestUser, @Body(new ZodValidationPipe(createSchema)) body: z.infer<typeof createSchema>) {
    this.assertFinance(user, PERMISSIONS.finance.expenses_create); return this.expenses.create(body, user);
  }

  @Post(':id/submit')
  submit(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) { this.assertFinance(user, PERMISSIONS.finance.expenses_submit); return this.expenses.submit(id, user); }

  @Post(':id/approve')
  approve(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(noteSchema)) body: z.infer<typeof noteSchema>) {
    this.assertFinance(user, PERMISSIONS.finance.expenses_approve); return this.expenses.approve(id, body.comment, user);
  }

  @Post(':id/reject')
  reject(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(rejectSchema)) body: z.infer<typeof rejectSchema>) {
    this.assertFinance(user, PERMISSIONS.finance.expenses_reject); return this.expenses.reject(id, body.reason, user);
  }

  @Post(':id/pay')
  pay(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(paySchema)) body: z.infer<typeof paySchema>) {
    this.assertFinance(user, PERMISSIONS.finance.expenses_pay); return this.expenses.markPaid(id, body.method, body.paymentReference, user);
  }

  @Get(':id/attachments/:attachmentId')
  async download(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string, @Param('attachmentId', ParseUUIDPipe) attachmentId: string) {
    this.assertFinance(user, PERMISSIONS.finance.expenses_view);
    const attachment = await this.expenses.getAttachment(id, attachmentId);
    const file = await readFile(join(process.cwd(), 'private-expenses', attachment.storageKey));
    return new StreamableFile(file, { type: attachment.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}` });
  }

  @Post(':id/attachments')
  @UseInterceptors(FilesInterceptor('files', 5, { limits: { fileSize: 8 * 1024 * 1024, files: 5 } }))
  async upload(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: UploadFile[]) {
    this.assertFinance(user, PERMISSIONS.finance.expenses_create);
    if (!files?.length) throw new BadRequestException('Sélectionnez au moins un justificatif.');
    if (files.some(file => !allowedMime.includes(file.mimetype) || !validSignature(file))) throw new BadRequestException('Formats acceptés : PDF, JPG et PNG valides.');
    const expense = await this.expenses.findOne(id);
    if (!['DRAFT', 'REJECTED'].includes(expense.status)) throw new BadRequestException('Ajoutez les justificatifs avant de soumettre la dépense.');
    const directory = join(process.cwd(), 'private-expenses');
    await mkdir(directory, { recursive: true });
    const stored = await Promise.all(files.map(async file => {
      const extension = file.mimetype === 'application/pdf' ? '.pdf' : file.mimetype === 'image/jpeg' ? '.jpg' : '.png';
      const attachmentId = randomUUID();
      const storageKey = `${randomUUID()}${extension}`;
      await writeFile(join(directory, storageKey), file.buffer, { flag: 'wx' });
      return { id: attachmentId, storageKey, url: `/admin/expenses/${id}/attachments/${attachmentId}`, originalName: file.originalname.slice(0,255), mimeType: file.mimetype, size: file.size };
    }));
    return this.expenses.addAttachments(id, stored, user);
  }
}
