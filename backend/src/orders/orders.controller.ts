import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  ForbiddenException,
  StreamableFile,
} from '@nestjs/common';
import { Readable } from 'stream';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequireRoles } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { OrdersService } from './orders.service';
import { CreateCheckoutDto, CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { createCheckoutSchema, createOrderSchema, orderListQuerySchema, updateOrderStatusSchema } from '../common/validation/schemas';
import { hasPermission, PERMISSIONS } from '../lib/permissions';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  async list(@CurrentUser() user: RequestUser, @Query(new ZodValidationPipe(orderListQuerySchema)) query: any) {
    return this.ordersService.list(user, query);
  }

  @Get('dashboard')
  async dashboard(@CurrentUser() user: RequestUser) {
    return this.ordersService.getDashboard(user);
  }

  @Get('export')
  async export(@CurrentUser() user: RequestUser, @Query(new ZodValidationPipe(z.object({ shopId: z.string().uuid().optional() }))) query: { shopId?: string }) {
    const rows = await this.ordersService.exportCsv(user, query.shopId);
    return new StreamableFile(Readable.from(rows), {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="commandes-suguba.csv"',
    });
  }

  @Post('checkout')
  async checkout(@CurrentUser() user: RequestUser, @Body(new ZodValidationPipe(createCheckoutSchema)) dto: CreateCheckoutDto) {
    if (!hasPermission(user, PERMISSIONS.orders.add_order)) throw new ForbiddenException('Permission manquante pour commander.');
    if (user.role !== 'CLIENT' && user.role !== 'MERCHANT' && user.role !== Role.ADMIN) {
      throw new ForbiddenException('Seuls les clients, marchands ou administrateurs autorisés peuvent commander.');
    }
    if (user.role === Role.ADMIN && !dto.customerId) {
      throw new ForbiddenException('Un client est requis pour créer une commande administrative.');
    }
    if (user.role !== Role.ADMIN && dto.customerId && dto.customerId !== user.id) {
      throw new ForbiddenException('Vous ne pouvez commander que pour votre propre compte.');
    }
    return this.ordersService.checkout(dto.customerId ?? user.id, dto);
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body(new ZodValidationPipe(createOrderSchema)) dto: CreateOrderDto) {
    if (!hasPermission(user, PERMISSIONS.orders.add_order)) throw new ForbiddenException('Permission manquante pour commander.');
    if (user.role !== 'CLIENT' && user.role !== 'MERCHANT' && user.role !== Role.ADMIN) {
      throw new ForbiddenException('Seuls les clients, marchands ou administrateurs autorisés peuvent commander.');
    }
    if (user.role === Role.ADMIN && !dto.customerId) {
      throw new ForbiddenException('Un client est requis pour créer une commande administrative.');
    }
    if (user.role !== Role.ADMIN && dto.customerId && dto.customerId !== user.id) {
      throw new ForbiddenException('Vous ne pouvez commander que pour votre propre compte.');
    }
    return this.ordersService.create(dto.customerId ?? user.id, dto);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(user, id);
  }

  @Patch(':id/driver')
  async assignDriver(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({ driverId: z.string().uuid().nullable() }))) dto: { driverId: string | null },
  ) {
    return this.ordersService.assignDriver(user, id, dto.driverId);
  }
  @Patch(':id/status')
  async updateStatus(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateOrderStatusSchema)) dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateStatus(user, id, dto.status, dto.reason);
  }
}
