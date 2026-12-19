import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { PaymentMethod } from '@prisma/client';
import { createOrderSchema } from '../src/common/validation/schemas';
import { CreateOrderDto } from '../src/orders/dto/create-order.dto';

describe('single-order payment method validation', () => {
  const payload = {
    shopId: 'shop-1',
    paymentReference: '',
    items: [{ variantId: 'variant-1', quantity: 1 }],
  };

  it.each([PaymentMethod.MOBILE_MONEY, PaymentMethod.CASH_ON_DELIVERY])(
    'accepts %s in the Zod API schema',
    (paymentMethod) => {
      expect(createOrderSchema.safeParse({ ...payload, paymentMethod }).success).toBe(true);
    },
  );

  it.each([PaymentMethod.MOBILE_MONEY, PaymentMethod.CASH_ON_DELIVERY])(
    'accepts %s in the class-validator DTO',
    async (paymentMethod) => {
      const dto = plainToInstance(CreateOrderDto, { ...payload, paymentMethod });
      await expect(validate(dto)).resolves.toHaveLength(0);
    },
  );

  it('rejects unsupported payment methods in the Zod API schema', () => {
    expect(createOrderSchema.safeParse({ ...payload, paymentMethod: 'CHEQUE' }).success).toBe(false);
  });
});
