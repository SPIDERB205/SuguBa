import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put, Query, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CatalogService } from './catalog.service';
import { CatalogQueryDto } from './dto/catalog-query.dto';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { catalogQuerySchema, productReviewSchema, ProductReviewInput, publicShopQuerySchema, PublicShopQueryInput } from '../common/validation/schemas';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequireRoles } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('shops')
  async publicShops(@Query(new ZodValidationPipe(publicShopQuerySchema)) query: PublicShopQueryInput) {
    return this.catalogService.publicShops(query);
  }

  @Get('shops/:id')
  async publicShop(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.publicShop(id);
  }

  @Get('categories')
  publicCategories() {
    return this.catalogService.publicCategories();
  }

  @Get('products')
  async publicProducts(@Query(new ZodValidationPipe(catalogQuerySchema)) query: CatalogQueryDto) {
    return this.catalogService.publicProducts(query);
  }

  @Get('products/:id')
  async publicProduct(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.publicProduct(id);
  }

  @Put('shops/:id/follow')
  @RequireRoles(Role.CLIENT)
  @UseGuards(JwtAuthGuard)
  followShop(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.catalogService.followShop(id, user.id);
  }

  @Get('shops/:id/follow')
  @RequireRoles(Role.CLIENT)
  @UseGuards(JwtAuthGuard)
  followStatus(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.catalogService.isShopFollowed(id, user.id);
  }

  @Delete('shops/:id/follow')
  @RequireRoles(Role.CLIENT)
  @UseGuards(JwtAuthGuard)
  unfollowShop(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.catalogService.unfollowShop(id, user.id);
  }

  @Put('products/:id/review')
  @RequireRoles(Role.CLIENT)
  @UseGuards(JwtAuthGuard)
  reviewProduct(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(productReviewSchema)) dto: ProductReviewInput,
  ) {
    return this.catalogService.reviewProduct(id, user.id, dto);
  }
}
