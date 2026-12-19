import { IsOptional, IsString, IsInt, Min, Max, IsBoolean, IsNumber, IsIn } from 'class-validator';

export class CatalogQueryDto {
  @IsOptional() @IsString()
  q?: string;

  @IsOptional() @IsString()
  categoryId?: string;

  @IsOptional() @IsString()
  shopId?: string;

  @IsOptional() @IsString()
  region?: string;

  @IsOptional() @IsString()
  neighborhood?: string;

  @IsOptional() @IsNumber() @Min(0)
  minPrice?: number;

  @IsOptional() @IsNumber() @Min(0)
  maxPrice?: number;

  @IsOptional() @IsString()
  shopCategoryId?: string;

  @IsOptional() @IsIn(['recommended', 'newest', 'name', 'price_asc', 'price_desc', 'best_selling', 'promotions'])
  sort?: 'recommended' | 'newest' | 'name' | 'price_asc' | 'price_desc' | 'best_selling' | 'promotions';

  @IsOptional() @IsInt() @Min(1) @Max(5)
  minRating?: number;

  @IsOptional() @IsInt() @Min(1)
  page?: number = 1;

  @IsOptional() @IsInt() @Min(1)
  pageSize?: number = 20;

  @IsOptional() @IsBoolean()
  inStockOnly?: boolean = false;
}
