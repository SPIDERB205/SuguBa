import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OrderStatus, Role, UserStatus } from '@prisma/client';
import { DriversService } from '../src/drivers/drivers.service';
import { OrdersService } from '../src/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RequestUser } from '../src/common/types/request-user.type';

describe('driver assignment permissions and lifecycle', () => {
  const assignOnlyAdmin = {
    id: 'admin-1',
    role: Role.ADMIN,
    permissions: ['orders.assign_driver'],
  } as RequestUser;

  it('lists only minimal active and available driver fields with orders.assign_driver alone', async () => {
    const available = [{ id: 'driver-1', name: 'Awa', phone: '70000000', status: UserStatus.ACTIVE, driverAvailable: true }];
    const prisma = { user: { findMany: jest.fn().mockResolvedValue(available) } };
    const service = new DriversService(prisma as unknown as PrismaService);

    await expect(service.listAvailableForAssignment(assignOnlyAdmin)).resolves.toEqual({ items: available });
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: true },
      select: { id: true, name: true, phone: true, status: true, driverAvailable: true },
    }));
  });

  it('does not expose the assignment list without orders.assign_driver', async () => {
    const prisma = { user: { findMany: jest.fn() } };
    const service = new DriversService(prisma as unknown as PrismaService);
    const userWithoutPermission = { ...assignOnlyAdmin, permissions: [] } as RequestUser;

    await expect(service.listAvailableForAssignment(userWithoutPermission)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('assigns and returns the assigned driver without requiring users.view_user', async () => {
    const order = { id: 'order-1', shopId: 'shop-1', status: OrderStatus.CONFIRMED, driverId: null, paymentMethod: 'MOBILE_MONEY', totalAmount: 5000 };
    const assignedOrder = { id: order.id, driver: { id: 'driver-1', name: 'Awa', phone: '70000000' } };
    const tx: any = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue(assignedOrder),
      },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      order: { findUnique: jest.fn().mockResolvedValue(order) },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'driver-1', role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: true }) },
      $transaction: jest.fn((callback: (client: any) => Promise<unknown>) => callback(tx)),
    };
    const service = new OrdersService(prisma as PrismaService);

    await expect(service.assignDriver(assignOnlyAdmin, order.id, 'driver-1')).resolves.toEqual(assignedOrder);
    expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: order.id, status: OrderStatus.CONFIRMED, driverId: null },
      data: expect.objectContaining({ driverId: 'driver-1' }),
    }));
    expect(tx.orderAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'DRIVER_ASSIGNED', newDriverId: 'driver-1' }),
    }));
  });

  it('supports reassignment and records the previous and new driver', async () => {
    const order = { id: 'order-2', shopId: 'shop-1', status: OrderStatus.DELIVERING, driverId: 'driver-old', paymentMethod: 'MOBILE_MONEY', totalAmount: 5000 };
    const tx: any = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: order.id, driver: { id: 'driver-new', name: 'Moussa', phone: null } }),
      },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      order: { findUnique: jest.fn().mockResolvedValue(order) },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'driver-new', role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: true }) },
      $transaction: jest.fn((callback: (client: any) => Promise<unknown>) => callback(tx)),
    };
    const service = new OrdersService(prisma as PrismaService);

    await service.assignDriver(assignOnlyAdmin, order.id, 'driver-new');
    expect(tx.orderAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'DRIVER_REASSIGNED',
        previousDriverId: 'driver-old',
        newDriverId: 'driver-new',
      }),
    }));
  });

  it('rejects an inactive or unavailable driver before changing the order', async () => {
    const order = { id: 'order-3', shopId: 'shop-1', status: OrderStatus.CONFIRMED, driverId: null, paymentMethod: 'MOBILE_MONEY', totalAmount: 5000 };
    const prisma: any = {
      order: { findUnique: jest.fn().mockResolvedValue(order) },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'driver-1', role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: false }) },
      $transaction: jest.fn(),
    };
    const service = new OrdersService(prisma as PrismaService);

    await expect(service.assignDriver(assignOnlyAdmin, order.id, 'driver-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
