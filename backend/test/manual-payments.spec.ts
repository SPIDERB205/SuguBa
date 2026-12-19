import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ManualPaymentStatus, PaymentProvider } from '@prisma/client';
import { ManualPaymentsService } from '../src/payments/manual-payments.service';

describe('ManualPaymentsService', () => {
  const prisma: any = {
    paymentInstructionSettings: { findUnique: jest.fn() },
    manualPaymentSubmission: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const service = new ManualPaymentsService(prisma);
  const actor = { id: 'customer-1', phone: '22370000000', role: 'CLIENT' } as any;
  const validPdf = {
    buffer: Buffer.from('%PDF-1.7\nproof'),
    mimetype: 'application/pdf',
    originalname: 'receipt.pdf',
    size: 13,
  };

  beforeEach(() => jest.clearAllMocks());

  it('refuses Wave for the manual proof workflow', async () => {
    await expect(service.submit({
      targetType: 'order', targetId: 'order-1', provider: PaymentProvider.WAVE,
      payerPhone: '70000000', transactionReference: 'REF12345', idempotencyKey: 'manual-key-12345',
    }, validPdf, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.paymentInstructionSettings.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a file whose content does not match its declared MIME type', async () => {
    await expect(service.submit({
      targetType: 'order', targetId: 'order-1', provider: PaymentProvider.ORANGE_MONEY,
      payerPhone: '70000000', transactionReference: 'REF12345', idempotencyKey: 'manual-key-12345',
    }, { ...validPdf, buffer: Buffer.from('not a PDF') }, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.paymentInstructionSettings.findUnique).not.toHaveBeenCalled();
  });

  it('rejects proofs larger than five megabytes', async () => {
    await expect(service.submit({
      targetType: 'order', targetId: 'order-1', provider: PaymentProvider.MOOV_MONEY,
      payerPhone: '70000000', transactionReference: 'REF12345', idempotencyKey: 'manual-key-12345',
    }, { ...validPdf, size: 5 * 1024 * 1024 + 1 }, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.paymentInstructionSettings.findUnique).not.toHaveBeenCalled();
  });

  it('does not reject an already processed submission a second time', async () => {
    prisma.manualPaymentSubmission.updateMany.mockResolvedValue({ count: 0 });
    prisma.manualPaymentSubmission.findUnique.mockResolvedValue({ id: 'submission-1' });
    await expect(service.reject('submission-1', 'Preuve illisible', { id: 'admin-1' } as any))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('returns not found when rejecting an unknown submission', async () => {
    prisma.manualPaymentSubmission.updateMany.mockResolvedValue({ count: 0 });
    prisma.manualPaymentSubmission.findUnique.mockResolvedValue(null);
    await expect(service.reject('missing', 'Preuve illisible', { id: 'admin-1' } as any))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('records a rejection reason for a pending submission', async () => {
    prisma.manualPaymentSubmission.updateMany.mockResolvedValue({ count: 1 });
    const rejected = { id: 'submission-1', status: ManualPaymentStatus.REJECTED, rejectionReason: 'Preuve illisible' };
    prisma.manualPaymentSubmission.findUnique.mockResolvedValue(rejected);
    await expect(service.reject('submission-1', 'Preuve illisible', { id: 'admin-1' } as any))
      .resolves.toEqual(rejected);
    expect(prisma.manualPaymentSubmission.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'submission-1', status: ManualPaymentStatus.PENDING_REVIEW },
      data: expect.objectContaining({ status: ManualPaymentStatus.REJECTED, rejectionReason: 'Preuve illisible' }),
    }));
  });
});
