import {
  Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe,
  Patch, Post, Query, SetMetadata, UseGuards,
} from '@nestjs/common';
import { ClaimCategory, ClaimPriority, ClaimStatus, Role } from '@prisma/client';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ROLES_KEY, RolesGuard } from '../common/guards/roles.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequestUser } from '../common/types/request-user.type';
import { hasPermission, PERMISSIONS } from '../lib/permissions';
import { ClaimsService } from './claims.service';

const createSchema = z.object({
  customerId: z.string().uuid(),
  orderId: z.string().uuid().optional(),
  category: z.nativeEnum(ClaimCategory),
  priority: z.nativeEnum(ClaimPriority).optional(),
  subject: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(5000),
});
const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(ClaimStatus).optional(),
  priority: z.nativeEnum(ClaimPriority).optional(),
  category: z.nativeEnum(ClaimCategory).optional(),
  q: z.string().trim().max(120).optional(),
  customerId: z.string().uuid().optional(),
  assignedToId: z.union([z.string().uuid(), z.literal('UNASSIGNED')]).optional(),
});
const assignSchema = z.object({ assignedToId: z.string().uuid().nullable() });
const statusSchema = z.object({
  status: z.nativeEnum(ClaimStatus),
  resolution: z.string().trim().min(5).max(3000).optional(),
  note: z.string().trim().max(1000).optional(),
});
const messageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  isInternal: z.boolean().default(false),
});

@Controller('claims')
@SetMetadata(ROLES_KEY, [Role.ADMIN])
@UseGuards(JwtAuthGuard, RolesGuard)
export class ClaimsController {
  constructor(private readonly claims: ClaimsService) {}

  @Post()
  create(@CurrentUser() user: RequestUser, @Body(new ZodValidationPipe(createSchema)) body: z.infer<typeof createSchema>) {
    this.assertManage(user);
    return this.claims.create(body, user);
  }

  @Get()
  list(@CurrentUser() user: RequestUser, @Query(new ZodValidationPipe(listSchema)) query: z.infer<typeof listSchema>) {
    this.assertView(user);
    return this.claims.list(query);
  }

  @Get(':id')
  findOne(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    this.assertView(user);
    return this.claims.findOne(id);
  }

  @Patch(':id/assignment')
  assign(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(assignSchema)) body: z.infer<typeof assignSchema>,
  ) {
    this.assertManage(user);
    return this.claims.assign(id, body.assignedToId, user);
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(statusSchema)) body: z.infer<typeof statusSchema>,
  ) {
    this.assertManage(user);
    return this.claims.updateStatus(id, body.status, body.resolution, body.note, user);
  }

  @Post(':id/messages')
  addMessage(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(messageSchema)) body: z.infer<typeof messageSchema>,
  ) {
    this.assertManage(user);
    return this.claims.addMessage(id, body.body, body.isInternal, user);
  }

  private assertView(user: RequestUser) {
    if (!hasPermission(user, PERMISSIONS.claims.view_claim)) throw new ForbiddenException('Permission manquante pour consulter les réclamations.');
  }

  private assertManage(user: RequestUser) {
    if (!hasPermission(user, PERMISSIONS.claims.manage_claim)) throw new ForbiddenException('Permission manquante pour gérer les réclamations.');
  }
}
