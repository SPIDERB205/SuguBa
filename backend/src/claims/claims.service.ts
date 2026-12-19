import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClaimCategory, ClaimPriority, ClaimStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { notifyAdmins } from '../notifications/notifications.service';
import { RequestUser } from '../common/types/request-user.type';

type CreateClaimInput = {
  customerId: string;
  orderId?: string;
  category: ClaimCategory;
  priority?: ClaimPriority;
  subject: string;
  description: string;
};
type ClaimListInput = {
  page: number;
  limit: number;
  status?: ClaimStatus;
  priority?: ClaimPriority;
  category?: ClaimCategory;
  q?: string;
  customerId?: string;
  assignedToId?: string;
};

@Injectable()
export class ClaimsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateClaimInput, actor: RequestUser) {
    const customer = await this.prisma.user.findUnique({ where: { id: input.customerId }, select: { id: true, role: true } });
    if (!customer || customer.role !== Role.CLIENT) throw new NotFoundException('Client introuvable.');
    if (input.orderId) {
      const order = await this.prisma.order.findUnique({ where: { id: input.orderId }, select: { id: true, customerId: true } });
      if (!order || order.customerId !== input.customerId) throw new BadRequestException('La commande ne correspond pas au client.');
    }

    const createdClaim = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.claim.create({
        data: {
          customerId: input.customerId,
          orderId: input.orderId,
          category: input.category,
          priority: input.priority ?? ClaimPriority.NORMAL,
          subject: input.subject,
          description: input.description,
          audits: { create: { actorId: actor.id, action: 'CREATED', note: 'Réclamation créée depuis l’administration.' } },
        },
        include: this.detailInclude(),
      });
      return claim;
    });
    await notifyAdmins(this.prisma, {
      type: 'NEW_CLAIM',
      title: 'Nouvelle réclamation',
      message: input.subject,
      link: '/customers',
    });
    return createdClaim;
  }

  async list(query: ClaimListInput) {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.assignedToId ? { assignedToId: query.assignedToId === 'UNASSIGNED' ? null : query.assignedToId } : {}),
      ...(query.q ? {
        OR: [
          { subject: { contains: query.q, mode: 'insensitive' as const } },
          { description: { contains: query.q, mode: 'insensitive' as const } },
          { customer: { name: { contains: query.q, mode: 'insensitive' as const } } },
          { customer: { phone: { contains: query.q } } },
        ],
      } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.claim.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, phone: true, photoUrl: true } },
          assignedTo: { select: { id: true, name: true } },
          order: { select: { id: true, status: true, totalAmount: true } },
          _count: { select: { messages: true } },
        },
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.claim.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) };
  }

  async findOne(id: string) {
    const claim = await this.prisma.claim.findUnique({
      where: { id },
      include: this.detailInclude(),
    });
    if (!claim) throw new NotFoundException('Réclamation introuvable.');
    return claim;
  }

  async assign(id: string, assigneeId: string | null, actor: RequestUser) {
    const claim = await this.findOne(id);
    let assignee: { id: string; name: string; role: Role; status: string } | null = null;
    if (assigneeId) {
      assignee = await this.prisma.user.findUnique({
        where: { id: assigneeId },
        select: { id: true, name: true, role: true, status: true },
      });
      if (!assignee || assignee.role !== Role.ADMIN || assignee.status !== 'ACTIVE') {
        throw new BadRequestException('Le responsable doit être un administrateur actif.');
      }
    }
    const previousAssignee = claim.assignedTo?.name ?? null;
    const nextAssignee = assignee?.name ?? null;
    await this.prisma.$transaction([
      this.prisma.claim.update({ where: { id }, data: { assignedToId: assigneeId } }),
      this.prisma.claimAudit.create({
        data: {
          claimId: id,
          actorId: actor.id,
          action: assigneeId ? (claim.assignedToId ? 'REASSIGNED' : 'ASSIGNED') : 'UNASSIGNED',
          note: `Responsable : ${previousAssignee ?? 'Non attribuée'} → ${nextAssignee ?? 'Non attribuée'}.`,
          details: { previousAssignedToId: claim.assignedToId, assignedToId: assigneeId },
        },
      }),
    ]);
    if (assigneeId && assigneeId !== actor.id) {
      await this.prisma.notification.create({
        data: {
          userId: assigneeId,
          type: 'CLAIM_ASSIGNED',
          title: 'Réclamation affectée',
          message: `La réclamation « ${claim.subject} » vous a été affectée.`,
          link: '/claims',
        },
      });
    }
    return this.findOne(id);
  }

  async updateStatus(id: string, status: ClaimStatus, resolution: string | undefined, note: string | undefined, actor: RequestUser) {
    const current = await this.findOne(id);
    const allowedTransitions: Record<ClaimStatus, ClaimStatus[]> = {
      [ClaimStatus.OPEN]: [ClaimStatus.IN_PROGRESS, ClaimStatus.WAITING_CUSTOMER, ClaimStatus.RESOLVED, ClaimStatus.REJECTED],
      [ClaimStatus.IN_PROGRESS]: [ClaimStatus.WAITING_CUSTOMER, ClaimStatus.RESOLVED, ClaimStatus.REJECTED],
      [ClaimStatus.WAITING_CUSTOMER]: [ClaimStatus.IN_PROGRESS, ClaimStatus.RESOLVED, ClaimStatus.REJECTED],
      [ClaimStatus.RESOLVED]: [ClaimStatus.CLOSED, ClaimStatus.IN_PROGRESS],
      [ClaimStatus.REJECTED]: [ClaimStatus.CLOSED, ClaimStatus.IN_PROGRESS],
      [ClaimStatus.CLOSED]: [],
    };
    if (!allowedTransitions[current.status].includes(status)) {
      throw new BadRequestException('Transition de statut non autorisée.');
    }
    if ((status === ClaimStatus.RESOLVED || status === ClaimStatus.REJECTED) && !resolution?.trim()) {
      throw new BadRequestException('Une résolution ou un motif est obligatoire.');
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.claim.update({
        where: { id },
        data: {
          status,
          resolution: resolution?.trim() ?? (status === ClaimStatus.IN_PROGRESS ? null : undefined),
          resolvedAt: status === ClaimStatus.RESOLVED || status === ClaimStatus.REJECTED ? now : null,
          closedAt: status === ClaimStatus.CLOSED ? now : null,
        },
      }),
      this.prisma.claimAudit.create({
        data: {
          claimId: id,
          actorId: actor.id,
          action: 'STATUS_CHANGED',
          fromStatus: current.status,
          toStatus: status,
          note: note?.trim() || resolution?.trim(),
        },
      }),
    ]);
    // The customer receives only the public status/resolution update. Internal notes are never copied here.
    await this.prisma.notification.create({
      data: {
        userId: current.customerId,
        type: 'CLAIM_STATUS_CHANGED',
        title: 'Mise à jour de votre réclamation',
        message: status === ClaimStatus.RESOLVED || status === ClaimStatus.REJECTED
          ? `Votre réclamation « ${current.subject} » a été traitée : ${resolution?.trim()}.`
          : `Le statut de votre réclamation « ${current.subject} » a changé : ${status}.`,
        link: '/?view=my-claims',
      },
    });
    if (current.assignedToId && current.assignedToId !== actor.id) {
      await this.prisma.notification.create({
        data: {
          userId: current.assignedToId,
          type: 'CLAIM_STATUS_CHANGED',
          title: 'Réclamation mise à jour',
          message: `La réclamation « ${current.subject} » est maintenant au statut ${status}.`,
          link: '/claims',
        },
      });
    }
    return this.findOne(id);
  }
  async addMessage(id: string, body: string, isInternal: boolean, actor: RequestUser) {
    await this.findOne(id);
    await this.prisma.$transaction([
      this.prisma.claimMessage.create({ data: { claimId: id, senderId: actor.id, body: body.trim(), isInternal } }),
      this.prisma.claimAudit.create({
        data: { claimId: id, actorId: actor.id, action: isInternal ? 'INTERNAL_NOTE_ADDED' : 'MESSAGE_ADDED' },
      }),
    ]);
    return this.findOne(id);
  }

  private detailInclude() {
    return {
      customer: { select: { id: true, name: true, phone: true, email: true, photoUrl: true } },
      assignedTo: { select: { id: true, name: true, email: true } },
      order: { select: { id: true, status: true, totalAmount: true, createdAt: true } },
      messages: {
        include: { sender: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: 'asc' as const },
      },
      audits: {
        include: { actor: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: 'desc' as const },
      },
    };
  }
}
