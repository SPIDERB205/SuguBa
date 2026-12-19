import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';
import { getEffectiveShopPermissions } from '../lib/permissions';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: RequestUser) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return { items, unreadCount };
  }

  async markRead(user: RequestUser, id: string) {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (!result.count) {
      const exists = await this.prisma.notification.findFirst({ where: { id, userId: user.id }, select: { id: true } });
      if (!exists) throw new NotFoundException('Notification introuvable.');
    }
    return { success: true };
  }

  async markAllRead(user: RequestUser) {
    const result = await this.prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { success: true, updated: result.count };
  }
}

export async function notifyAdmins(
  prisma: PrismaService,
  notification: { type: string; title: string; message: string; link?: string },
) {
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN', status: 'ACTIVE' },
    select: { id: true },
  });
  if (!admins.length) return;
  await prisma.notification.createMany({
    data: admins.map(({ id }) => ({ userId: id, ...notification })),
  });
}


export async function notifyShopMembers(prisma: PrismaService, shopId: string, requiredPermission: string, notification: { type: string; title: string; message: string; link?: string }) {
  const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: {
    userId: true, user: { select: { role: true, status: true } },
    members: { where: { isActive: true, user: { status: 'ACTIVE' } }, select: { userId: true, role: true, customPermissions: true } },
  } });
  if (!shop) return;
  const recipients = new Set<string>();
  if (shop.user?.role === 'MERCHANT' && shop.user.status === 'ACTIVE') recipients.add(shop.userId);
  for (const member of shop.members ?? []) {
    if (getEffectiveShopPermissions(member.role, member.customPermissions).includes(requiredPermission)) {
      recipients.add(member.userId);
    }
  }
  if (recipients.size) await prisma.notification.createMany({ data: [...recipients].map((userId) => ({ userId, ...notification })) });
}
