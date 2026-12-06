import type { Address } from '../../entities/index.js';

export interface AddressDto {
  id: string;
  label: string | null;
  isDefault: boolean;
  recipientName: string;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postalCode: string;
  countryCode: string;
}

export const toAddressDto = (a: Address): AddressDto => ({
  id: a.id,
  label: a.label,
  isDefault: a.isDefault,
  recipientName: a.recipientName,
  phone: a.phone,
  line1: a.line1,
  line2: a.line2,
  city: a.city,
  state: a.state,
  postalCode: a.postalCode,
  countryCode: a.countryCode,
});
