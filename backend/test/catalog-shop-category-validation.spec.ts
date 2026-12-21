import { catalogQuerySchema } from '../src/common/validation/schemas';

const validShopCategoryId = `c${'a'.repeat(24)}`;

describe('catalog shopCategoryId validation', () => {
  it('accepts a valid CUID', () => {
    const result = catalogQuerySchema.safeParse({
      shopCategoryId: validShopCategoryId,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.shopCategoryId).toBe(validShopCategoryId);
    }
  });

  it.each(['not-a-cuid', ` ${validShopCategoryId} `])(
    'rejects an ID that does not match the CUID format: %s',
    (shopCategoryId) => {
    expect(
      catalogQuerySchema.safeParse({ shopCategoryId }).success,
    ).toBe(false);
    },
  );

  it('rejects an empty ID', () => {
    expect(
      catalogQuerySchema.safeParse({ shopCategoryId: '' }).success,
    ).toBe(false);
  });

  it('keeps shopCategoryId optional', () => {
    const result = catalogQuerySchema.safeParse({});

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty('shopCategoryId');
    }
  });
});
