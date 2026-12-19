import { IsString, IsOptional, IsInt, Min, IsBoolean, MaxLength } from 'class-validator';

export class UpdateProductDto {
  @IsOptional() @IsString() @MaxLength(120)
  categoryId?: string | null;

  @IsOptional() @IsString() @MaxLength(100)
  shopCategoryId?: string | null;

  @IsOptional() @IsString() @Min(2)
  name?: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsOptional() @IsInt() @Min(1)
  minOrderQty?: number;

  @IsOptional() @IsBoolean()
  isPublished?: boolean;

  @IsOptional() @IsString() @Min(2)
  slug?: string;
}
