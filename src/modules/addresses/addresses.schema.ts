import { z } from 'zod';
import { NON_EMPTY_MESSAGE, nonEmpty } from '../../shared/schemas.js';

const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();

const fields = {
  label: optionalText(50),
  recipientName: z.string().trim().min(1).max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{6,20}$/, 'Invalid phone number')
    .nullable()
    .optional(),
  line1: z.string().trim().min(1).max(200),
  line2: optionalText(200),
  city: z.string().trim().min(1).max(100),
  state: optionalText(100),
  postalCode: z.string().trim().min(2).max(20),
  /** ISO 3166-1 alpha-2, case-insensitive input. */
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use a 2-letter ISO country code'),
  isDefault: z.boolean().optional(),
};

export const createAddressBody = z.strictObject(fields);

export const updateAddressBody = z
  .strictObject({
    ...fields,
    recipientName: fields.recipientName.optional(),
    line1: fields.line1.optional(),
    city: fields.city.optional(),
    postalCode: fields.postalCode.optional(),
    countryCode: fields.countryCode.optional(),
  })
  .refine(nonEmpty, NON_EMPTY_MESSAGE);

export type CreateAddressBody = z.infer<typeof createAddressBody>;
export type UpdateAddressBody = z.infer<typeof updateAddressBody>;
