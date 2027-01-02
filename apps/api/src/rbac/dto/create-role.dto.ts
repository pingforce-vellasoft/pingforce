import {
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator';

export class CreateRoleDto {
  @Trim()
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  readonly name!: string;

  @Trim()
  @IsNotEmpty()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Z][A-Z0-9_]*$/, {
    message: 'code must be UPPER_SNAKE_CASE',
  })
  readonly code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  readonly description?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  readonly permissionIds?: string[];
}
