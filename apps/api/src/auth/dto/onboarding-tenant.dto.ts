import { IsNotEmpty, IsString, IsOptional, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Trim } from '../../common/decorators/trim.decorator';

export class OnboardingTenantDto {
  @Trim()
  @ApiProperty({ description: 'First name of the user' })
  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @Trim()
  @ApiProperty({ description: 'Last name of the user' })
  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @ApiProperty({ description: 'Mobile phone number (mandatory)' })
  @IsString()
  @IsNotEmpty()
  phone!: string;

  @Trim()
  @ApiProperty({ description: 'The official name of the company/tenant' })
  @IsString()
  @IsNotEmpty()
  tenantName!: string;

  @ApiProperty({ description: 'Industry category', required: false })
  @IsString()
  @IsOptional()
  industry?: string;

  @ApiProperty({ description: 'Legal Company Name', required: false })
  @IsString()
  @IsOptional()
  legalName?: string;

  @ApiProperty({ description: 'Company Address', required: false })
  @IsString()
  @IsOptional()
  address?: string;

  @ApiProperty({ description: 'City', required: false })
  @IsString()
  @IsOptional()
  city?: string;

  @ApiProperty({ description: 'State', required: false })
  @IsString()
  @IsOptional()
  state?: string;

  @ApiProperty({ description: 'Theme Color hex code', required: false })
  @IsString()
  @IsOptional()
  themeColor?: string;

  @ApiProperty({
    description: 'Logo as base64 / data URL (PNG, JPEG or WebP, max 2 MB)',
    required: false,
  })
  @IsString()
  @IsOptional()
  // ~2 MB decoded + data-URL prefix; exact checks in decodeImageDataUrl
  @MaxLength(2_800_100)
  logoBase64?: string;

  @ApiProperty({ description: 'Postal/ZIP Code', required: false })
  @IsString()
  @IsOptional()
  postalCode?: string;

  @ApiProperty({ description: 'Country', required: false })
  @IsString()
  @IsOptional()
  country?: string;

  @ApiProperty({ description: 'Billing Email', required: false })
  @IsString()
  @IsOptional()
  billingEmail?: string;
}
