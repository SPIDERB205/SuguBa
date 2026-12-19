import { IsOptional, IsString, IsInt, Min, IsBoolean } from 'class-validator';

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

  minPrice?: number;

  maxPrice?: number;

  sort?: 'newest' | 'price_asc' | 'price_desc';

  @IsOptional() @IsInt() @Min(1)
  page?: number = 1;

  @IsOptional() @IsInt() @Min(1)
  pageSize?: number = 20;

  @IsOptional() @IsBoolean()
  inStockOnly?: boolean = false;
}
