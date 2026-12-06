import type { DataSource, EntityManager, Repository } from 'typeorm';
import { Address } from '../../entities/index.js';

export type AddressData = Partial<
  Pick<
    Address,
    | 'label'
    | 'recipientName'
    | 'phone'
    | 'line1'
    | 'line2'
    | 'city'
    | 'state'
    | 'postalCode'
    | 'countryCode'
  >
>;

export class AddressesRepository {
  private readonly addresses: Repository<Address>;

  constructor(private readonly dataSource: DataSource) {
    this.addresses = dataSource.getRepository(Address);
  }

  listByUser(userId: string): Promise<Address[]> {
    return this.addresses.find({
      where: { userId },
      order: { isDefault: 'DESC', createdAt: 'ASC' },
    });
  }

  countByUser(userId: string): Promise<number> {
    return this.addresses.countBy({ userId });
  }

  /** Scoped by owner: another user's address is simply "not found". */
  findOwned(userId: string, id: string): Promise<Address | null> {
    return this.addresses.findOneBy({ id, userId });
  }

  findDefault(userId: string): Promise<Address | null> {
    return this.addresses.findOneBy({ userId, isDefault: true });
  }

  async create(userId: string, data: AddressData, makeDefault: boolean): Promise<Address> {
    return this.dataSource.transaction(async (manager) => {
      if (makeDefault) await this.clearDefault(manager, userId);
      const repo = manager.getRepository(Address);
      return repo.save(repo.create({ ...data, userId, isDefault: makeDefault }));
    });
  }

  async update(userId: string, id: string, data: AddressData, makeDefault: boolean): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      if (makeDefault) await this.clearDefault(manager, userId);
      await manager
        .getRepository(Address)
        .update({ id, userId }, { ...data, ...(makeDefault && { isDefault: true }) });
    });
  }

  /** Deletes the address; if it was the default, the oldest remaining one becomes default. */
  async delete(userId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Address);
      const removed = await repo.findOneBy({ id, userId });
      if (!removed) return;
      await repo.delete({ id, userId });
      if (removed.isDefault) {
        const next = await repo.findOne({ where: { userId }, order: { createdAt: 'ASC' } });
        if (next) await repo.update(next.id, { isDefault: true });
      }
    });
  }

  /** Unset first, then set: the partial unique index allows only one default at a time. */
  private async clearDefault(manager: EntityManager, userId: string): Promise<void> {
    await manager.getRepository(Address).update({ userId, isDefault: true }, { isDefault: false });
  }
}
