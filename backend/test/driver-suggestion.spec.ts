import { OrderStatus } from '@prisma/client';
import { OrdersService } from '../src/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('hybrid driver recommendation', () => {
  const order = {
    id: 'order-1',
    status: OrderStatus.CONFIRMED,
    driverId: null,
    deliveryLatitude: 12.6392,
    deliveryLongitude: -8.0029,
  };

  it('recommends the closest fresh-GPS driver while considering active workload', async () => {
    const now = new Date();
    const candidates = [
      {
        id: 'driver-far', name: 'Moussa', driverLastLatitude: 12.70, driverLastLongitude: -8.10,
        driverLocationUpdatedAt: now, _count: { assignedDeliveries: 0 },
      },
      {
        id: 'driver-near', name: 'Awa', driverLastLatitude: 12.6400, driverLastLongitude: -8.0030,
        driverLocationUpdatedAt: now, _count: { assignedDeliveries: 1 },
      },
    ];
    const prisma: any = {
      order: {
        findUnique: jest.fn().mockResolvedValue(order),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: { findMany: jest.fn().mockResolvedValue(candidates) },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new OrdersService(prisma as PrismaService);

    await expect((service as any).suggestDriverForOrder(order.id, 'admin-1')).resolves.toEqual({
      driverId: 'driver-near',
      driverName: 'Awa',
      reason: expect.stringContaining('Position GPS récente'),
    });
    expect(prisma.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: order.id, status: OrderStatus.CONFIRMED, driverId: null },
      data: expect.objectContaining({ suggestedDriverId: 'driver-near' }),
    }));
    expect(prisma.orderAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'DRIVER_SUGGESTED', newDriverId: 'driver-near' }),
    }));
  });

  it('does not suggest a driver when every available driver has reached the workload limit', async () => {
    const prisma: any = {
      order: { findUnique: jest.fn().mockResolvedValue(order), updateMany: jest.fn() },
      user: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'driver-full', name: 'Boubacar', driverLastLatitude: null, driverLastLongitude: null,
          driverLocationUpdatedAt: null, _count: { assignedDeliveries: 3 },
        }]),
      },
      orderAudit: { create: jest.fn() },
    };
    const service = new OrdersService(prisma as PrismaService);

    await expect((service as any).suggestDriverForOrder(order.id, 'admin-1')).resolves.toBeNull();
    expect(prisma.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: order.id, status: OrderStatus.CONFIRMED, driverId: null },
      data: expect.objectContaining({
        suggestedDriverId: null,
        driverSuggestionReason: expect.stringContaining('Aucun livreur actif'),
      }),
    }));
  });

  it('does not generate a suggestion for an order that is not confirmed or is already assigned', async () => {
    const prisma: any = {
      order: { findUnique: jest.fn().mockResolvedValue({ ...order, status: OrderStatus.DELIVERING, driverId: 'driver-1' }) },
      user: { findMany: jest.fn() },
      orderAudit: { create: jest.fn() },
    };
    const service = new OrdersService(prisma as PrismaService);

    await expect((service as any).suggestDriverForOrder(order.id, 'admin-1')).resolves.toBeNull();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});
