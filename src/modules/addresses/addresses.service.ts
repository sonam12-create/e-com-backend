import { AppError } from '../../shared/app-error.js';
import { toAddressDto, type AddressDto } from './addresses.dto.js';
import type { AddressesRepository } from './addresses.repository.js';
import type { CreateAddressBody, UpdateAddressBody } from './addresses.schema.js';

export const MAX_ADDRESSES_PER_USER = 20;

/** Every method is scoped to the calling user: other users' addresses are never visible. */
export class AddressesService {
  constructor(private readonly addresses: AddressesRepository) {}

  async list(userId: string): Promise<AddressDto[]> {
    return (await this.addresses.listByUser(userId)).map(toAddressDto);
  }

  async create(userId: string, body: CreateAddressBody): Promise<AddressDto> {
    const { isDefault, ...data } = body;
    const count = await this.addresses.countByUser(userId);
    if (count >= MAX_ADDRESSES_PER_USER) {
      throw AppError.badRequest(`You can save at most ${MAX_ADDRESSES_PER_USER} addresses`);
    }
    // The first address is always the default.
    const created = await this.addresses.create(userId, data, count === 0 || isDefault === true);
    return toAddressDto(created);
  }

  async update(userId: string, id: string, body: UpdateAddressBody): Promise<AddressDto> {
    const current = await this.findOwnedOrThrow(userId, id);
    const { isDefault, ...data } = body;
    if (isDefault === false && current.isDefault) {
      throw AppError.badRequest('Set another address as default instead');
    }
    await this.addresses.update(userId, id, data, isDefault === true && !current.isDefault);
    return toAddressDto(await this.findOwnedOrThrow(userId, id));
  }

  async setDefault(userId: string, id: string): Promise<AddressDto> {
    return this.update(userId, id, { isDefault: true });
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.findOwnedOrThrow(userId, id);
    await this.addresses.delete(userId, id);
  }

  private async findOwnedOrThrow(userId: string, id: string) {
    const address = await this.addresses.findOwned(userId, id);
    if (!address) throw AppError.notFound('Address not found');
    return address;
  }
}
