import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequireRoles } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CreateProductVariantDto } from './dto/create-product-variant.dto';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  createProductSchema,
  createVariantSchema,
  productListQuerySchema,
  productQuerySchema,
  updateProductSchema,
  variantSchema,
  imageUrlSchema,
} from '../common/validation/schemas';
@Controller('products')
@UseGuards(JwtAuthGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @RequireRoles(Role.ADMIN, Role.MERCHANT, Role.CLIENT)
  async list(@Query(new ZodValidationPipe(productListQuerySchema)) query: any) {
    return this.productsService.list(query);
  }

  @Get('merchant')
  async listMerchantProducts(@CurrentUser() user: RequestUser, @Query() query: Record<string, any>) {
    return this.productsService.listMerchantProducts(user, query);
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body(new ZodValidationPipe(createProductSchema)) dto: CreateProductDto) {
    return this.productsService.create(user, dto);
  }

  @Get(':id')
  @RequireRoles(Role.ADMIN, Role.MERCHANT, Role.CLIENT)
  async findOne(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.findById(user, id);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateProductSchema)) dto: UpdateProductDto,
  ) {
    return this.productsService.update(user, id, dto);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.remove(user, id);
  }

  @Post(':id/variants')
  async addVariant(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createVariantSchema)) dto: CreateProductVariantDto,
  ) {
    return this.productsService.addVariant(user, id, dto);
  }

  @Patch(':id/variants/:variantId')
  async updateVariant(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body(new ZodValidationPipe(variantSchema.partial())) dto: Partial<CreateProductVariantDto>,
  ) {
    return this.productsService.updateVariant(user, productId, variantId, dto);
  }

  @Delete(':id/variants/:variantId')
  async deleteVariant(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
  ) {
    return this.productsService.deleteVariant(user, productId, variantId);
  }

  @Post(':id/images')
  async addImage(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Body(new ZodValidationPipe(z.object({ url: imageUrlSchema, position: z.coerce.number().int().min(0).default(0) })))
    dto: { url: string; position?: number },
  ) {
    return this.productsService.addImage(user, productId, dto);
  }

  @Delete(':id/images/:imageId')
  async deleteImage(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.productsService.deleteImage(user, productId, imageId);
  }
}
