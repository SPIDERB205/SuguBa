import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DriverDocumentType, DriverDocumentStatus, Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';
import { hasPermission, PERMISSIONS } from '../lib/permissions';

@Injectable()
export class DriversService {
  constructor(private readonly prisma: PrismaService) {}

  async listAvailableForAssignment(actor: RequestUser) {
    this.assertAdminPermission(actor, PERMISSIONS.orders.assign_driver);
    const items = await this.prisma.user.findMany({
      where: { role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: true },
      select: { id: true, name: true, phone: true, status: true, driverAvailable: true },
      orderBy: { name: 'asc' },
      take: 100,
    });
    return { items };
  }

  async list(actor: RequestUser, query: { page: number; limit: number; q?: string; status?: UserStatus }) {
    this.assertAdminPermission(actor, PERMISSIONS.users.view_user);
    const where = {
      role: Role.DRIVER,
      ...(query.status ? { status: query.status } : {}),
      ...(query.q ? {
        OR: [
          { name: { contains: query.q, mode: 'insensitive' as const } },
          { phone: { contains: query.q, mode: 'insensitive' as const } },
          { username: { contains: query.q, mode: 'insensitive' as const } },
        ],
      } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true, name: true, phone: true, email: true, username: true,
          status: true, driverAvailable: true, driverLastLatitude: true,
          driverLastLongitude: true, driverLocationUpdatedAt: true,
          createdAt: true, updatedAt: true,
          _count: { select: { assignedDeliveries: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page: query.page, limit: query.limit };
  }

  async findOne(actor: RequestUser, id: string) {
    this.assertAdminPermission(actor, PERMISSIONS.users.view_user);
    const driver = await this.prisma.user.findFirst({
      where: { id, role: Role.DRIVER },
      select: {
        id: true, name: true, phone: true, email: true, username: true,
        status: true, driverAvailable: true, driverLastLatitude: true,
        driverLastLongitude: true, driverLocationUpdatedAt: true,
        createdAt: true, updatedAt: true,
        _count: { select: { assignedDeliveries: true } },
        assignedDeliveries: {
          select: { id: true, status: true, createdAt: true, deliveredAt: true, shop: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 30,
        },
        driverAudits: {
          select: { id: true, action: true, details: true, createdAt: true, actor: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    });
    if (!driver) throw new NotFoundException('Livreur introuvable.');
    return driver;
  }

  async setAvailability(actor: RequestUser, available: boolean) {
    if (actor.role !== Role.DRIVER) throw new ForbiddenException('Cette action est réservée au livreur connecté.');
    const user = await this.prisma.user.findUnique({ where: { id: actor.id }, select: { id: true, role: true, status: true, driverAvailable: true } });
    if (!user || user.role !== Role.DRIVER) throw new NotFoundException('Compte livreur introuvable.');
    if (user.status !== UserStatus.ACTIVE && available) throw new ForbiddenException('Un compte non actif ne peut pas passer disponible.');
    if (user.driverAvailable === available) return { driverAvailable: available };
    const updated = await this.prisma.user.update({ where: { id: actor.id }, data: { driverAvailable: available } });
    await this.prisma.driverAudit.create({
      data: { driverId: actor.id, actorId: actor.id, action: 'AVAILABILITY_CHANGED', details: { available } },
    });
    return { driverAvailable: updated.driverAvailable };
  }

  async setAdminStatus(actor: RequestUser, id: string, status: UserStatus, reason: string) {
    this.assertAdminPermission(actor, PERMISSIONS.users.manage_user_status);
    if (id === actor.id) throw new BadRequestException('Vous ne pouvez pas modifier votre propre statut.');
    const driver = await this.prisma.user.findFirst({
      where: { id, role: Role.DRIVER },
      select: { id: true, status: true, isSuperAdmin: true },
    });
    if (!driver) throw new NotFoundException('Livreur introuvable.');
    if (driver.status === status) return { status };
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { status, ...(status === UserStatus.SUSPENDED ? { driverAvailable: false } : {}) },
      });
      await tx.driverAudit.create({
        data: {
          driverId: id,
          actorId: actor.id,
          action: status === UserStatus.SUSPENDED ? 'DRIVER_SUSPENDED' : 'DRIVER_REACTIVATED',
          details: { previousStatus: driver.status, status, reason },
        },
      });
    });
    return { status };
  }

  async setAdminAvailability(actor: RequestUser, id: string, available: boolean, reason: string) {
    this.assertAdminPermission(actor, PERMISSIONS.users.manage_user_status);
    const driver = await this.prisma.user.findFirst({
      where: { id, role: Role.DRIVER },
      select: { id: true, status: true, driverAvailable: true },
    });
    if (!driver) throw new NotFoundException('Livreur introuvable.');
    if (available && driver.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Seul un livreur actif peut être forcé disponible.');
    }
    if (driver.driverAvailable === available) return { driverAvailable: available };
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { driverAvailable: available } });
      await tx.driverAudit.create({
        data: {
          driverId: id,
          actorId: actor.id,
          action: 'ADMIN_AVAILABILITY_OVERRIDE',
          details: { available, reason },
        },
      });
    });
    return { driverAvailable: available };
  }

  async updateLocation(actor: RequestUser, latitude: number, longitude: number) {
    if (actor.role !== Role.DRIVER) throw new ForbiddenException('Cette action est réservée au livreur connecté.');
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new BadRequestException('Coordonnées GPS invalides.');
    }
    const user = await this.prisma.user.findUnique({ where: { id: actor.id }, select: { id: true, role: true, status: true } });
    if (!user || user.role !== Role.DRIVER) throw new NotFoundException('Compte livreur introuvable.');
    if (user.status !== UserStatus.ACTIVE) throw new ForbiddenException('Un compte non actif ne peut pas transmettre sa position.');
    await this.prisma.user.update({
      where: { id: actor.id },
      data: { driverLastLatitude: latitude, driverLastLongitude: longitude, driverLocationUpdatedAt: new Date() },
    });
    return { received: true };
  }


  async listDocuments(actor: RequestUser, driverId: string) {
    if (actor.role === Role.DRIVER) {
      if (actor.id !== driverId) throw new ForbiddenException('Vous ne pouvez consulter que vos propres documents.');
    } else {
      this.assertAdminPermission(actor, PERMISSIONS.users.view_user);
    }
    const driver = await this.prisma.user.findFirst({ where: { id: driverId, role: Role.DRIVER }, select: { id: true } });
    if (!driver) throw new NotFoundException('Livreur introuvable.');
    return this.prisma.driverDocument.findMany({
      where: { driverId },
      select: {
        id: true, driverId: true, type: true, status: true, originalName: true,
        mimeType: true, size: true, createdAt: true, reviewedAt: true, reviewNote: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addDocument(actor: RequestUser, driverId: string, file: {
    originalname: string; filename: string; mimetype: string; size: number;
  }, type: string) {
    if (actor.role !== Role.DRIVER || actor.id !== driverId) {
      throw new ForbiddenException('Seul le livreur connecté peut déposer ses documents.');
    }
    const driver = await this.prisma.user.findFirst({ where: { id: driverId, role: Role.DRIVER }, select: { id: true, status: true } });
    if (!driver) throw new NotFoundException('Compte livreur introuvable.');
    if (driver.status === UserStatus.SUSPENDED || driver.status === UserStatus.DELETED || driver.status === UserStatus.REFUSED) {
      throw new ForbiddenException('Ce compte ne peut pas déposer de document actuellement.');
    }
    if (!Object.values(DriverDocumentType).includes(type as DriverDocumentType)) {
      throw new BadRequestException('Type de document invalide.');
    }
    return this.prisma.driverDocument.create({
      data: {
        driverId, type: type as DriverDocumentType, originalName: file.originalname,
        storedName: file.filename, mimeType: file.mimetype, size: file.size, uploadedById: actor.id,
      },
      select: {
        id: true, driverId: true, type: true, status: true, originalName: true,
        mimeType: true, size: true, createdAt: true,
      },
    });
  }

  async getDocumentFile(actor: RequestUser, driverId: string, documentId: string) {
    if (actor.role === Role.DRIVER) {
      if (actor.id !== driverId) throw new ForbiddenException('Accès limité à vos propres documents.');
    } else {
      this.assertAdminPermission(actor, PERMISSIONS.users.view_user);
    }
    const document = await this.prisma.driverDocument.findFirst({ where: { id: documentId, driverId } });
    if (!document) throw new NotFoundException('Document introuvable.');
    return document;
  }

  async reviewDocument(actor: RequestUser, driverId: string, documentId: string, status: 'APPROVED' | 'REJECTED', note?: string) {
    this.assertAdminPermission(actor, PERMISSIONS.users.manage_user_status);
    if (status === 'REJECTED' && !note?.trim()) {
      throw new BadRequestException('Un motif est obligatoire pour refuser un document.');
    }
    return this.prisma.$transaction(async (tx) => {
      const document = await tx.driverDocument.findFirst({ where: { id: documentId, driverId } });
      if (!document) throw new NotFoundException('Document introuvable.');
      const reviewed = await tx.driverDocument.update({
        where: { id: documentId },
        data: { status: status as DriverDocumentStatus, reviewedAt: new Date(), reviewedById: actor.id, reviewNote: note?.trim() || null },
        select: { id: true, type: true, status: true, reviewedAt: true, reviewNote: true },
      });
      await tx.driverAudit.create({
        data: {
          driverId, actorId: actor.id, action: status === 'APPROVED' ? 'DOCUMENT_APPROVED' : 'DOCUMENT_REJECTED',
          details: { documentId, type: document.type, note: note?.trim() || null },
        },
      });
      return reviewed;
    });
  }

  private assertAdminPermission(actor: RequestUser, permission: string) {
    if (actor.role !== Role.ADMIN || !hasPermission(actor, permission)) {
      throw new ForbiddenException('Permission insuffisante pour gérer les livreurs.');
    }
  }
}
