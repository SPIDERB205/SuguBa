import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { OrderStatus, Role } from '@prisma/client';
import { createHmac } from 'crypto';
import { DeliveryService } from '../src/delivery/delivery.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Delivery OTP security', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalOtpSecret = process.env.DELIVERY_OTP_SECRET;
  const secret = 'delivery-otp-test-secret-with-32-bytes-minimum';

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.DELIVERY_OTP_SECRET = secret;
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalOtpSecret === undefined) delete process.env.DELIVERY_OTP_SECRET;
    else process.env.DELIVERY_OTP_SECRET = originalOtpSecret;
    jest.restoreAllMocks();
  });

  const makeOrder = (overrides: Record<string, unknown> = {}) => ({
    id: 'order-1',
    customerId: 'customer-1',
    driverId: 'driver-1',
    status: OrderStatus.DELIVERING,
    paymentMethod: 'CASH_ON_DELIVERY',
    paidAt: null,
    deliveryOtpHash: null,
    deliveryOtpExpiresAt: null,
    deliveryOtpRequestedAt: null,
    deliveryOtpAttempts: 0,
    deliveryOtpVerifiedAt: null,
    ...overrides,
  });

  const hashOtp = (orderId: string, otp: string) =>
    createHmac('sha256', secret).update(`${orderId}:${otp}`).digest('hex');

  it('refuses to issue an undeliverable OTP in production', async () => {
    process.env.NODE_ENV = 'production';
    const findUnique = jest.fn();
    const service = new DeliveryService({
      order: { findUnique },
    } as unknown as PrismaService);

    await expect(service.requestDeliveryOtp(
      { id: 'customer-1', role: Role.CLIENT } as any,
      'order-1',
    )).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(findUnique).not.toHaveBeenCalled();
  });

  it('stores only an HMAC and applies the five-minute expiry when issuing an OTP', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const service = new DeliveryService({
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrder()),
        updateMany,
      },
    } as unknown as PrismaService);

    const result = await service.requestDeliveryOtp(
      { id: 'customer-1', role: Role.CLIENT } as any,
      'order-1',
    );

    const data = updateMany.mock.calls[0][0].data;
    const developmentOtp = result.developmentOtp;
    if (!developmentOtp) throw new Error('Le code de développement doit être retourné en mode test.');
    expect(developmentOtp).toMatch(/^\d{6}$/);
    expect(data.deliveryOtpHash).toBe(hashOtp('order-1', developmentOtp));
    expect(data.deliveryOtpHash).not.toBe(developmentOtp);
    expect(data.deliveryOtpExpiresAt.getTime() - data.deliveryOtpRequestedAt.getTime()).toBe(5 * 60 * 1000);
    expect(data.deliveryOtpAttempts).toBe(0);
  });

  it('rejects an OTP request when a concurrent request wins the cooldown update', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const service = new DeliveryService({
      order: { findUnique: jest.fn().mockResolvedValue(makeOrder()), updateMany },
    } as unknown as PrismaService);

    await expect(service.requestDeliveryOtp(
      { id: 'customer-1', role: Role.CLIENT } as any,
      'order-1',
    )).rejects.toBeInstanceOf(ConflictException);

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'order-1',
        customerId: 'customer-1',
        status: OrderStatus.DELIVERING,
        driverId: { not: null },
        OR: expect.any(Array),
      }),
    }));
  });

  it('does not let another customer request the order OTP', async () => {
    const updateMany = jest.fn();
    const service = new DeliveryService({
      order: { findUnique: jest.fn().mockResolvedValue(makeOrder({ customerId: 'other-customer' })), updateMany },
    } as unknown as PrismaService);

    await expect(service.requestDeliveryOtp(
      { id: 'customer-1', role: Role.CLIENT } as any,
      'order-1',
    )).rejects.toBeInstanceOf(ForbiddenException);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('enforces the OTP resend cooldown', async () => {
    const updateMany = jest.fn();
    const service = new DeliveryService({
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrder({
          deliveryOtpRequestedAt: new Date(Date.now() - 10_000),
        })),
        updateMany,
      },
    } as unknown as PrismaService);

    await expect(service.requestDeliveryOtp(
      { id: 'customer-1', role: Role.CLIENT } as any,
      'order-1',
    )).rejects.toBeInstanceOf(ConflictException);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('does not let a different driver confirm the delivery', async () => {
    const updateMany = jest.fn();
    const service = new DeliveryService({
      order: { findUnique: jest.fn().mockResolvedValue(makeOrder()), updateMany },
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-2', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    )).rejects.toBeInstanceOf(ForbiddenException);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('persists an incorrect OTP attempt before rejecting the code', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const service = new DeliveryService({
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrder({
          deliveryOtpHash: hashOtp('order-1', '123456'),
          deliveryOtpExpiresAt: new Date(Date.now() + 60_000),
        })),
        updateMany,
      },
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '000000',
    )).rejects.toBeInstanceOf(BadRequestException);

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'order-1',
        driverId: 'driver-1',
        deliveryOtpAttempts: { lt: 5 },
      }),
      data: { deliveryOtpAttempts: { increment: 1 } },
    }));
  });

  it('blocks confirmation after the maximum number of failed OTP attempts', async () => {
    const updateMany = jest.fn();
    const service = new DeliveryService({
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrder({
          deliveryOtpHash: hashOtp('order-1', '123456'),
          deliveryOtpExpiresAt: new Date(Date.now() + 60_000),
          deliveryOtpAttempts: 5,
        })),
        updateMany,
      },
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    )).rejects.toBeInstanceOf(ForbiddenException);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('rejects an OTP attempt when another request has already consumed the attempt limit', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const service = new DeliveryService({
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrder({
          deliveryOtpHash: hashOtp('order-1', '123456'),
          deliveryOtpExpiresAt: new Date(Date.now() + 60_000),
          deliveryOtpAttempts: 4,
        })),
        updateMany,
      },
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    )).rejects.toBeInstanceOf(ConflictException);

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'order-1',
        driverId: 'driver-1',
        deliveryOtpAttempts: { lt: 5 },
      }),
      data: { deliveryOtpAttempts: { increment: 1 } },
    }));
  });

  it('rejects an expired OTP without consuming another attempt', async () => {
    const updateMany = jest.fn();
    const service = new DeliveryService({
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrder({
          deliveryOtpHash: hashOtp('order-1', '123456'),
          deliveryOtpExpiresAt: new Date(Date.now() - 1_000),
        })),
        updateMany,
      },
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    )).rejects.toBeInstanceOf(BadRequestException);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('confirms a COD handover without marking the order paid', async () => {
    const order = makeOrder({
      deliveryOtpHash: hashOtp('order-1', '123456'),
      deliveryOtpExpiresAt: new Date(Date.now() + 60_000),
    });
    const attemptUpdate = jest.fn().mockResolvedValue({ count: 1 });
    const verifyUpdate = jest.fn().mockResolvedValue({ count: 1 });
    const deliveredOrder = { ...order, status: OrderStatus.DELIVERED, paidAt: null };
    const tx = {
      order: {
        updateMany: verifyUpdate,
        findUnique: jest.fn().mockResolvedValue({ ...order, deliveryOtpVerifiedAt: new Date() }),
        update: jest.fn().mockResolvedValue(deliveredOrder),
      },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new DeliveryService({
      order: { findUnique: jest.fn().mockResolvedValue(order), updateMany: attemptUpdate },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService);

    const result = await service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    );

    expect(result).toEqual(deliveredOrder);
    expect(verifyUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'order-1', driverId: 'driver-1' }),
      data: { deliveryOtpVerifiedAt: expect.any(Date) },
    }));
    expect(tx.order.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'order-1' },
      data: expect.objectContaining({
        status: OrderStatus.DELIVERED,
        deliveryOtpHash: null,
      }),
    }));
    expect(result.paidAt).toBeNull();
    expect(tx.orderAudit.create).toHaveBeenCalled();
  });

  it('rejects a second concurrent valid OTP confirmation before settling delivery', async () => {
    const order = makeOrder({
      deliveryOtpHash: hashOtp('order-1', '123456'),
      deliveryOtpExpiresAt: new Date(Date.now() + 60_000),
    });
    const attemptUpdate = jest.fn().mockResolvedValue({ count: 1 });
    const verifyUpdate = jest.fn().mockResolvedValue({ count: 0 });
    const deliveredOrderUpdate = jest.fn();
    const auditCreate = jest.fn();
    const tx = {
      order: {
        updateMany: verifyUpdate,
        findUnique: jest.fn(),
        update: deliveredOrderUpdate,
      },
      orderAudit: { create: auditCreate },
    };
    const transaction = jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx));
    const service = new DeliveryService({
      order: { findUnique: jest.fn().mockResolvedValue(order), updateMany: attemptUpdate },
      $transaction: transaction,
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    )).rejects.toBeInstanceOf(ConflictException);

    expect(attemptUpdate).toHaveBeenCalledTimes(1);
    expect(verifyUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'order-1',
        driverId: 'driver-1',
        deliveryOtpVerifiedAt: null,
        deliveryOtpHash: order.deliveryOtpHash,
      }),
      data: { deliveryOtpVerifiedAt: expect.any(Date) },
    }));
    expect(deliveredOrderUpdate).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('refuses to confirm a COD handover when the order is already marked paid', async () => {
    const order = makeOrder({
      paidAt: new Date(),
      deliveryOtpHash: hashOtp('order-1', '123456'),
      deliveryOtpExpiresAt: new Date(Date.now() + 60_000),
    });
    const verifiedOrder = { ...order, deliveryOtpVerifiedAt: new Date() };
    const verifyUpdate = jest.fn().mockResolvedValue({ count: 1 });
    const orderUpdate = jest.fn();
    const auditCreate = jest.fn();
    const tx = {
      order: {
        updateMany: verifyUpdate,
        findUnique: jest.fn().mockResolvedValue(verifiedOrder),
        update: orderUpdate,
      },
      orderAudit: { create: auditCreate },
    };
    const service = new DeliveryService({
      order: { findUnique: jest.fn().mockResolvedValue(order), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    )).rejects.toBeInstanceOf(ConflictException);

    expect(orderUpdate).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('refuses to release a mobile-money delivery without an active held commission', async () => {
    const order = makeOrder({
      paymentMethod: 'MOBILE_MONEY',
      paidAt: new Date(),
      deliveryOtpHash: hashOtp('order-1', '123456'),
      deliveryOtpExpiresAt: new Date(Date.now() + 60_000),
    });
    const verifiedOrder = { ...order, deliveryOtpVerifiedAt: new Date() };
    const orderUpdate = jest.fn();
    const commissionFind = jest.fn().mockResolvedValue(null);
    const tx = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue(verifiedOrder),
        update: orderUpdate,
      },
      orderCommission: { findUnique: commissionFind },
      orderAudit: { create: jest.fn() },
      merchantWallet: { findUnique: jest.fn() },
      ledgerEntry: { create: jest.fn() },
    };
    const service = new DeliveryService({
      order: { findUnique: jest.fn().mockResolvedValue(order), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService);

    await expect(service.confirmDeliveryWithOtp(
      { id: 'driver-1', role: Role.DRIVER } as any,
      'order-1',
      '123456',
    )).rejects.toBeInstanceOf(ConflictException);

    expect(commissionFind).toHaveBeenCalledWith({ where: { orderId: 'order-1' } });
    expect(orderUpdate).not.toHaveBeenCalled();
    expect(tx.merchantWallet.findUnique).not.toHaveBeenCalled();
    expect(tx.ledgerEntry.create).not.toHaveBeenCalled();
  });
});
