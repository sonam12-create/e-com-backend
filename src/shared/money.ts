import { z } from 'zod';

/**
 * Money is numeric(12,2) in Postgres and a decimal string in TypeScript ("19.99").
 * Arithmetic is done in integer cents so floating-point drift never touches totals.
 */
export function toCents(amount: string): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match) throw new Error(`Invalid money amount: ${amount}`);
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export function fromCents(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** Accepts 19.99 or "19.99"; outputs a normalised "19.99" string. Max 9,999,999,999.99. */
export const moneyInput = z
  .union([z.string().trim(), z.number().nonnegative()])
  .transform(String)
  .pipe(
    z
      .string()
      .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Must be a non-negative amount with up to 2 decimals'),
  )
  .transform((value) => fromCents(toCents(value)));
