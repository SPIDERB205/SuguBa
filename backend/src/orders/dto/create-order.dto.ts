import { IsString, IsOptional, IsEnum, IsInt, IsNumber, Min, Max, MinLength, IsArray, ValidateNested, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { OrderStatus, PaymentMethod } from '@prisma/client';

export class CreateOrderItemDto {
  @IsString()
  variantId!: string;

  @IsInt() @Min(1)
  quantity!: number;

  @IsOptional() @IsNumber() @Min(0)
  expectedUnitPrice?: number;

  @IsOptional() @IsNumber() @Min(0)
  expectedTotalPrice?: number;
}

export class CreateOrderDto {
  @IsOptional() @IsString()
  customerId?: string;

  @IsString()
  shopId!: string;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsOptional() @IsString()
  paymentReference?: string;

  @IsOptional() @IsString() @MinLength(5) @MaxLength(500)
  deliveryAddress?: string;

  @IsOptional() @IsString() @MaxLength(120)
  deliveryNeighborhood?: string;

  @IsOptional() @IsNumber() @Min(-90) @Max(90)
  deliveryLatitude?: number;

  @IsOptional() @IsNumber() @Min(-180) @Max(180)
  deliveryLongitude?: number;

  @IsOptional() @IsString()
  notes?: string;

  @IsOptional() @IsString()
  promoCode?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}

export class CreateCheckoutDto {
  @IsOptional() @IsString()
  customerId?: string;

  @IsOptional() @IsString() @MinLength(5) @MaxLength(500)
  deliveryAddress?: string;

  @IsOptional() @IsString() @MaxLength(120)
  deliveryNeighborhood?: string;

  @IsOptional() @IsNumber() @Min(-90) @Max(90)
  deliveryLatitude?: number;

  @IsOptional() @IsNumber() @Min(-180) @Max(180)
  deliveryLongitude?: number;


  @IsString() @MaxLength(128)
  idempotencyKey!: string;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsOptional() @IsString()
  notes?: string;

  @IsOptional() @IsString()
  promoCode?: string;

  @IsArray() @ValidateNested({ each: true }) @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}

export class UpdateOrderStatusDto {
  @IsEnum(OrderStatus)
  status!: OrderStatus;
}
