import { LedgerAccount, LedgerDirection, LedgerEntryType, MerchantPayoutMode, MerchantPayoutStatus, Prisma } from '@prisma/client';
import { WalletsService } from '../src/wallets/wallets.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Manual merchant payout accounting', () => {
  it('posts the payout-clearing settlement against the bank when a manual payout succeeds', async () => {
    const payout = {
      id: 'payout-1',
      walletId: 'wallet-1',
      shopId: 'shop-1',
      requestedById: 'merchant-1',
      mode: MerchantPayoutMode.MANUAL,
      status: MerchantPayoutStatus.REQUESTED,
      amount: new Prisma.Decimal(12000),
      currency: 'XOF',
      providerReference: null,
    };
    const updated = { ...payout, status: MerchantPayoutStatus.SUCCEEDED };
    const tx = {
      merchantPayout: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(payout)
          .mockResolvedValueOnce(updated),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      merchantPayoutAudit: {
        findFirst: jest.fn().mockResolvedValue({ actorId: 'admin-reviewer' }),
        create: jest.fn().mockResolvedValue({}),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(tx)),
      shop: { findUnique: jest.fn().mockResolvedValue(null) },
      notification: { create: jest.fn() },
    };
    const service = new WalletsService(prisma as unknown as PrismaService, []);

    await expect(service.resolveManualPayout(
      payout.id, true, 'Virement confirmé sur le relevé bancaire', 'admin-finalizer',
    )).resolves.toEqual(updated);

    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(2);
    expect(tx.ledgerEntry.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        walletId: payout.walletId,
        shopId: payout.shopId,
        merchantPayoutId: payout.id,
        type: LedgerEntryType.MERCHANT_PAYOUT,
        account: LedgerAccount.PAYOUT_CLEARING,
        direction: LedgerDirection.DEBIT,
        amount: payout.amount,
        currency: 'XOF',
        idempotencyKey: 'payout:payout-1:clearing-settlement',
      }),
    });
    expect(tx.ledgerEntry.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({
        merchantPayoutId: payout.id,
        type: LedgerEntryType.MERCHANT_PAYOUT,
        account: LedgerAccount.CASH_BANK,
        direction: LedgerDirection.CREDIT,
        amount: payout.amount,
        currency: 'XOF',
        idempotencyKey: 'payout:payout-1:cash-bank-settlement',
      }),
    });
    expect(tx.merchantPayout.updateMany).toHaveBeenCalledWith({
      where: { id: payout.id, status: MerchantPayoutStatus.REQUESTED },
      data: expect.objectContaining({ status: MerchantPayoutStatus.SUCCEEDED, processedAt: expect.any(Date) }),
    });
  });
});
