import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  createCategorySchema,
  updateCategorySchema,
} from '../common/validation/schemas';
import { ShopCategoriesService, CreateShopCategoryInput, UpdateShopCategoryInput } from './shop-categories.service';
import { ParseCuidPipe } from './parse-cuid.pipe';

@Controller('shops/:shopId/categories')
@UseGuards(JwtAuthGuard)
export class ShopCategoriesController {
  constructor(private readonly shopCategoriesService: ShopCategoriesService) {}

  @Get()
  async list(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @CurrentUser() user: RequestUser,
  ) {
    return this.shopCategoriesService.listByShop(shopId, user);
  }

  @Post()
  async create(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(createCategorySchema)) dto: CreateShopCategoryInput,
  ) {
    return this.shopCategoriesService.create(shopId, user, dto);
  }

  @Patch(':id')
  async update(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('id', ParseCuidPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(updateCategorySchema)) dto: UpdateShopCategoryInput,
  ) {
    return this.shopCategoriesService.update(shopId, id, user, dto);
  }

  @Delete(':id')
  async remove(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('id', ParseCuidPipe) id: string,
    @CurrentUser() user: RequestUser,
  ) {
    return this.shopCategoriesService.remove(shopId, id, user);
  }
}
