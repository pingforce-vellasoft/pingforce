import { Transform } from 'class-transformer';

/** Trims text before validation, so blank text fails `@IsNotEmpty()`. */
export const Trim = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
