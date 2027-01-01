import { BadRequestException } from '@nestjs/common';

/** Reads an optional date from the request; an unreadable one is a 400. */
export function queryDate(name: string, value: unknown): Date | undefined {
  if (value === undefined || value === '') return undefined;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`${name} must be a valid date`);
  }
  return date;
}
