import { BadRequestException } from '@nestjs/common';

/** Largest value a PostgreSQL integer, and so Prisma's skip/take, accepts. */
const MAX_INT = 2_147_483_647;

/**
 * Reads an optional whole number from the query string. Absent or blank means
 * "use the default"; anything else that is not in range is a 400, because
 * Prisma throws (500) on NaN.
 */
export function queryInt(
  name: string,
  value: unknown,
  { min = 0, max = MAX_INT }: { min?: number; max?: number } = {},
): number | undefined {
  if (value === undefined || value === '') return undefined;
  const text = String(value);
  const parsed = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!(parsed >= min && parsed <= max)) {
    throw new BadRequestException(
      `${name} must be a whole number from ${min} to ${max}`,
    );
  }
  return parsed;
}
