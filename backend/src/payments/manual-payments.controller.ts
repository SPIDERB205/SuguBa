import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe,
  Post, Query, StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ManualPaymentStatus, PaymentProvider } from '@prisma/client';
import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequestUser } from '../common/types/request-user.type';
import { ManualPaymentsService } from './manual-payments.service';
import { hasPermission, PERMISSIONS } from '../lib/permissions';

class SubmitManualPaymentDto {
  @IsEnum(PaymentProvider) provider!: PaymentProvider;
  @IsString() @MinLength(8) @MaxLength(20) payerPhone!: string;
  @IsString() @MinLength(4) @MaxLength(100) transactionReference!: string;
  @IsString() @MinLength(12) @MaxLength(120) idempotencyKey!: string;
}
class RejectManualPaymentDto {
  @IsString() @MinLength(5) @MaxLength(500) reason!: string;
}

type UploadedProof = { buffer:Buffer; mimetype:string; originalname:string; size:number };

@Controller('payments/manual')
@UseGuards(JwtAuthGuard)
export class ManualPaymentsController {
  constructor(private readonly service:ManualPaymentsService){}
  private assertFinance(user:RequestUser, permission:string){if(!hasPermission(user, permission))throw new ForbiddenException(`Permission requise: ${permission}`);}

  @Post(':targetType/:targetId')
  @UseInterceptors(FileInterceptor('proof',{limits:{fileSize:5*1024*1024,files:1}}))
  submit(
    @Param('targetType') targetType:string,
    @Param('targetId',ParseUUIDPipe) targetId:string,
    @Body() body:SubmitManualPaymentDto,
    @UploadedFile() proof:UploadedProof,
    @CurrentUser() user:RequestUser,
  ){
    if(targetType!=='order'&&targetType!=='group') throw new BadRequestException('Cible de paiement invalide.');
    return this.service.submit({targetType,targetId,...body},proof,user);
  }

  @Get()
  mine(@CurrentUser() user:RequestUser){return this.service.listMine(user);}

  @Get(':id/proof')
  async proof(@Param('id',ParseUUIDPipe) id:string,@CurrentUser() user:RequestUser){
    const file=await this.service.getProof(id,user);
    return new StreamableFile(file.buffer,{type:file.type,disposition:'inline'});
  }

  @Get(':id')
  detail(@Param('id',ParseUUIDPipe) id:string,@CurrentUser() user:RequestUser){
    return this.service.getMine(id,user);
  }

  @Get('/admin/queue')
  async adminQueue(
    @CurrentUser() user:RequestUser,
    @Query('status') status?:string,@Query('provider') provider?:string,
    @Query('page') page='1',@Query('limit') limit='20',
  ){
    this.assertFinance(user, PERMISSIONS.finance.payments_view);
    if(status&&!Object.values(ManualPaymentStatus).includes(status as ManualPaymentStatus)) throw new BadRequestException('Statut invalide.');
    if(provider && provider !== PaymentProvider.ORANGE_MONEY && provider !== PaymentProvider.MOOV_MONEY && provider !== PaymentProvider.WAVE) throw new BadRequestException('Opérateur invalide.');
    const p=Number(page),l=Number(limit);
    if(!Number.isInteger(p)||p<1||!Number.isInteger(l)||l<1||l>100) throw new BadRequestException('Pagination invalide.');
    return this.service.listAdmin({status:status as ManualPaymentStatus|undefined,provider:provider as PaymentProvider|undefined,page:p,limit:l});
  }

  @Get('/admin/:id')
  adminDetail(@Param('id',ParseUUIDPipe) id:string,@CurrentUser() user:RequestUser){
    this.assertFinance(user, PERMISSIONS.finance.payments_view);return this.service.getAdmin(id);
  }

  @Post('/admin/:id/approve')
  approve(@Param('id',ParseUUIDPipe) id:string,@CurrentUser() user:RequestUser){
    this.assertFinance(user, PERMISSIONS.finance.payments_manage);return this.service.approve(id,user);
  }

  @Post('/admin/:id/reject')
  reject(@Param('id',ParseUUIDPipe) id:string,@Body() body:RejectManualPaymentDto,@CurrentUser() user:RequestUser){
    this.assertFinance(user, PERMISSIONS.finance.payments_manage);return this.service.reject(id,body.reason,user);
  }
}
