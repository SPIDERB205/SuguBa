import { Type } from 'class-transformer';
import { IsString, IsOptional, IsInt, Min, MinLength, IsNumber, IsBoolean, MaxLength, IsArray, ArrayNotEmpty, ValidateNested } from 'class-validator';
import { BulkPricingMode } from '@prisma/client';

export class CreateProductVariantDto {
  @IsOptional() @IsString() @MaxLength(30)
  size?: string;

  @IsOptional() @IsString() @MaxLength(30)
  color?: string;

  @IsOptional() @IsString() @MaxLength(50)
  sku?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  price!: number;

  @Type(() => Number)
  @IsInt() @Min(0)
  stockQty!: number;

  @IsOptional()
  pricingMode?: BulkPricingMode;

  @IsOptional() @IsArray()
  priceTiers?: Array<{ minQuantity: number; price: number }>;
}

export class CreateProductDto {
  @IsOptional() @IsString()
  shopId?: string;

  @IsOptional() @IsString()
  categoryId?: string | null;

  @IsOptional() @IsString()
  shopCategoryId?: string | null;

  @IsString() @MinLength(2)
  name!: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @Type(() => Number)
  @IsOptional() @IsInt() @Min(1)
  minOrderQty?: number;

  @IsOptional() @IsBoolean()
  isPublished?: boolean;

  @IsString() @MinLength(2)
  slug!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => CreateProductVariantDto)
  variants!: CreateProductVariantDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductImageInputDto)
  images?: ProductImageInputDto[];
}

export class ProductImageInputDto {
  @IsString()
  @MaxLength(500)
  url!: string;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

export class UpdateProductDto {
  @IsOptional() @IsString()
  categoryId?: string | null;

  @IsOptional() @IsString()
  shopCategoryId?: string | null;

  @IsOptional() @IsString() @MinLength(2)
  name?: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @Type(() => Number)
  @IsOptional() @IsInt() @Min(1)
  minOrderQty?: number;

  @IsOptional() @IsBoolean()
  isPublished?: boolean;

  @IsOptional() @IsString() @MinLength(2)
  slug?: string;
}
