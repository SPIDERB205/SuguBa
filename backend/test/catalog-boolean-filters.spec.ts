import {
  catalogQuerySchema,
  productListQuerySchema,
  productQuerySchema,
  publicShopQuerySchema,
  shopQuerySchema,
} from '../src/common/validation/schemas';

const filters = [
  {
    name: 'catalog inStockOnly',
    field: 'inStockOnly',
    omittedValue: false,
    parse: (value: unknown) =>
      catalogQuerySchema.safeParse({ inStockOnly: value }),
    parseOmitted: () => catalogQuerySchema.safeParse({}),
  },
  {
    name: 'public shops verifiedOnly',
    field: 'verifiedOnly',
    omittedValue: false,
    parse: (value: unknown) =>
      publicShopQuerySchema.safeParse({ verifiedOnly: value }),
    parseOmitted: () => publicShopQuerySchema.safeParse({}),
  },
  {
    name: 'shops isVerified',
    field: 'isVerified',
    omittedValue: undefined,
    parse: (value: unknown) => shopQuerySchema.safeParse({ isVerified: value }),
    parseOmitted: () => shopQuerySchema.safeParse({}),
  },
  {
    name: 'shops onlyPublished',
    field: 'onlyPublished',
    omittedValue: true,
    parse: (value: unknown) =>
      shopQuerySchema.safeParse({ onlyPublished: value }),
    parseOmitted: () => shopQuerySchema.safeParse({}),
  },
  {
    name: 'product list onlyPublished',
    field: 'onlyPublished',
    omittedValue: false,
    parse: (value: unknown) =>
      productListQuerySchema.safeParse({ onlyPublished: value }),
    parseOmitted: () => productListQuerySchema.safeParse({}),
  },
  {
    name: 'product query inStockOnly',
    field: 'inStockOnly',
    omittedValue: false,
    parse: (value: unknown) =>
      productQuerySchema.safeParse({ inStockOnly: value }),
    parseOmitted: () => productQuerySchema.safeParse({}),
  },
] as const;

const acceptedValues: ReadonlyArray<[boolean | string, boolean]> = [
  [true, true],
  [false, false],
  ['true', true],
  ['false', false],
];

const rejectedValues = ['yes', 'no', '1', '0', 'invalid', '', null];

describe.each(filters)('$name', ({ field, parse, parseOmitted, omittedValue }) => {
  it.each(acceptedValues)('accepts %p as %p', (value, expected) => {
    expect(parse(value)).toMatchObject({
      success: true,
      data: { [field]: expected },
    });
  });

  it.each(rejectedValues)('rejects %p', (value) => {
    expect(parse(value).success).toBe(false);
  });

  it('preserves the existing behavior when omitted', () => {
    const result = parseOmitted();
    expect(result.success).toBe(true);

    if (!result.success) throw result.error;

    if (omittedValue === undefined) {
      expect(
        Object.prototype.hasOwnProperty.call(result.data, field),
      ).toBe(false);
    } else {
      expect(result.data).toHaveProperty(field, omittedValue);
    }
  });
});
