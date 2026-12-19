import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';

export type UpdatePaymentInstructionsInput = {
  orangePhone: string;
  moovPhone: string;
  wavePhone: string;
  orangeHolderName: string;
  moovHolderName: string;
  waveHolderName: string;
  orangeEnabled: boolean;
  moovEnabled: boolean;
  waveEnabled: boolean;
  instructions: string;
  reason: string;
};

@Injectable()
export class PaymentInstructionsService {
  constructor(private readonly prisma: PrismaService) {}

  async getPublicInstructions() {
    const settings = await this.prisma.paymentInstructionSettings.findUnique({
      where: { id: 'default' },
      select: {
        orangePhone: true,
        moovPhone: true,
        wavePhone: true,
        orangeHolderName: true,
        moovHolderName: true,
        waveHolderName: true,
        orangeEnabled: true,
        moovEnabled: true,
        waveEnabled: true,
        instructions: true,
        updatedAt: true,
      },
    });
    if (!settings) throw new NotFoundException('Les instructions de paiement ne sont pas encore configurées.');
    return {
      currency: 'XOF',
      operators: [
        {
          code: 'ORANGE_MONEY',
          label: 'Orange Money',
          phone: settings.orangePhone,
          holderName: settings.orangeHolderName,
          enabled: settings.orangeEnabled,
        },
        {
          code: 'MOOV_MONEY',
          label: 'Moov Money',
          phone: settings.moovPhone,
          holderName: settings.moovHolderName,
          enabled: settings.moovEnabled,
        },
        {
          code: 'WAVE',
          label: 'Wave',
          phone: settings.wavePhone,
          holderName: settings.waveHolderName,
          enabled: settings.waveEnabled && Boolean(settings.wavePhone),
        },
      ],
      instructions: settings.instructions,
      updatedAt: settings.updatedAt,
    };
  }

  async getAdminSettings() {
    const settings = await this.prisma.paymentInstructionSettings.findUnique({
      where: { id: 'default' },
      select: {
        orangePhone: true,
        moovPhone: true,
        wavePhone: true,
        orangeHolderName: true,
        moovHolderName: true,
        waveHolderName: true,
        orangeEnabled: true,
        moovEnabled: true,
        waveEnabled: true,
        instructions: true,
        updatedAt: true,
        updatedBy: { select: { id: true, name: true } },
      },
    });
    if (!settings) throw new NotFoundException('Les paramètres de paiement ne sont pas initialisés.');
    return settings;
  }

  async updateSettings(input: UpdatePaymentInstructionsInput, actor: RequestUser) {
    if (!/^\\d{8,15}$/.test(input.orangePhone) || !/^\\d{8,15}$/.test(input.moovPhone) || (input.waveEnabled && !/^\\d{8,15}$/.test(input.wavePhone))) {
      throw new BadRequestException('Les numéros doivent contenir uniquement 8 à 15 chiffres.');
    }

    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.paymentInstructionSettings.findUnique({ where: { id: 'default' } });
      if (!previous) throw new NotFoundException('Les paramètres de paiement ne sont pas initialisés.');

      const next = await tx.paymentInstructionSettings.update({
        where: { id: 'default' },
        data: {
          orangePhone: input.orangePhone,
          moovPhone: input.moovPhone,
          wavePhone: input.wavePhone,
          orangeHolderName: input.orangeHolderName.trim(),
          moovHolderName: input.moovHolderName.trim(),
          waveHolderName: input.waveHolderName.trim(),
          orangeEnabled: input.orangeEnabled,
          moovEnabled: input.moovEnabled,
          waveEnabled: input.waveEnabled,
          instructions: input.instructions.trim(),
          updatedById: actor.id,
        },
        select: {
          orangePhone: true,
          moovPhone: true,
          wavePhone: true,
          orangeHolderName: true,
          moovHolderName: true,
          waveHolderName: true,
          orangeEnabled: true,
          moovEnabled: true,
          waveEnabled: true,
          instructions: true,
          updatedAt: true,
          updatedBy: { select: { id: true, name: true } },
        },
      });

      const previousData = {
        orangePhone: previous.orangePhone,
        moovPhone: previous.moovPhone,
        wavePhone: previous.wavePhone,
        orangeHolderName: previous.orangeHolderName,
        moovHolderName: previous.moovHolderName,
        waveHolderName: previous.waveHolderName,
        orangeEnabled: previous.orangeEnabled,
        moovEnabled: previous.moovEnabled,
        waveEnabled: previous.waveEnabled,
        instructions: previous.instructions,
      };
      const nextData = {
        orangePhone: next.orangePhone,
        moovPhone: next.moovPhone,
        wavePhone: next.wavePhone,
        orangeHolderName: next.orangeHolderName,
        moovHolderName: next.moovHolderName,
        waveHolderName: next.waveHolderName,
        orangeEnabled: next.orangeEnabled,
        moovEnabled: next.moovEnabled,
        waveEnabled: next.waveEnabled,
        instructions: next.instructions,
      };

      await tx.paymentInstructionAudit.create({
        data: {
          actorId: actor.id,
          previousData: previousData as Prisma.InputJsonValue,
          nextData: nextData as Prisma.InputJsonValue,
          reason: input.reason.trim(),
        },
      });
      return next;
    });
  }
}
