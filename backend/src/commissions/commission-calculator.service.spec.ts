import { calculateCommission } from './commission-calculator.service';

describe('calculateCommission', () => {
  it('calcule la commission et répartit les frais Mobile Money au prorata', () => {
    expect(calculateCommission({
      subtotalProducts: 10_000,
      discountAmount: 0,
      deliveryFee: 2_000,
      mobileMoneyFee: 100,
    })).toEqual({
      commissionBase: 10_000,
      grossPlatformCommission: 1_500,
      grossMerchantProducts: 8_500,
      platformFeeShare: 15,
      merchantFeeShare: 85,
      netPlatformAmount: 1_485,
      netMerchantAmount: 10_415,
      totalPayment: 12_000,
    });
  });

  it('exclut la remise et conserve une répartition entière sans écart', () => {
    const result = calculateCommission({
      subtotalProducts: 10_000,
      discountAmount: 1_000,
      deliveryFee: 0,
      mobileMoneyFee: 7,
    });
    expect(result.commissionBase).toBe(9_000);
    expect(result.grossPlatformCommission + result.grossMerchantProducts).toBe(9_000);
    expect(result.platformFeeShare + result.merchantFeeShare).toBe(7);
  });
  it('applique un taux configurable', () => {
    const result = calculateCommission({
      subtotalProducts: 10_000,
      discountAmount: 0,
      deliveryFee: 0,
      mobileMoneyFee: 0,
      commissionRateBps: 1200,
    });
    expect(result.grossPlatformCommission).toBe(1_200);
    expect(result.grossMerchantProducts).toBe(8_800);
  });

});
