import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PaymentProvider } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import { hasPermission, PERMISSIONS } from '../lib/permissions';

@Controller('admin/payment-reconciliation')
@UseGuards(JwtAuthGuard)
export class PaymentReconciliationController {
 constructor(private readonly reconciliation:PaymentReconciliationService){}
 private assertFinance(user:RequestUser, permission:string){if(!hasPermission(user, permission))throw new ForbiddenException(`Permission requise: ${permission}`);}
 @Get() list(@CurrentUser() user:RequestUser){this.assertFinance(user, PERMISSIONS.finance.reconciliation_view);return this.reconciliation.list();}
 @Get(':id/candidates') candidates(@CurrentUser() user:RequestUser,@Param('id') id:string,@Query('q') q=''){this.assertFinance(user, PERMISSIONS.finance.reconciliation_view);return this.reconciliation.candidates(id,q);}
 @Get(':id') async detail(@CurrentUser() user:RequestUser,@Param('id') id:string){this.assertFinance(user, PERMISSIONS.finance.reconciliation_view);return this.reconciliation.detail(id);}
 @Post(':id/resolve')
 async resolve(@CurrentUser() user:RequestUser,@Param('id') id:string,@Body() body:{decision:'MATCH'|'REJECT';reason:string;paymentTransactionId?:string}){
  this.assertFinance(user, PERMISSIONS.finance.reconciliation_resolve);return this.reconciliation.resolveLine(id,body,user);
 }
 @Post('import') @UseInterceptors(FileInterceptor('file',{limits:{fileSize:5*1024*1024,files:1}}))
 async import(@CurrentUser() user:RequestUser,@Query('provider') provider:string,@UploadedFile() file?:{buffer:Buffer;originalname:string;size:number}){
  this.assertFinance(user, PERMISSIONS.finance.reconciliation_import);
  if(!Object.values(PaymentProvider).includes(provider as PaymentProvider))throw new BadRequestException('Opérateur invalide.');
  return this.reconciliation.import(provider as PaymentProvider,file as any,user);
 }
}
