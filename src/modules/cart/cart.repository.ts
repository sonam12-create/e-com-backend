import type { DataSource, Repository } from 'typeorm';
import { Cart, CartItem } from '../../entities/index.js';

export class CartRepository {
  private readonly carts: Repository<Cart>;
  private readonly items: Repository<CartItem>;

  constructor(dataSource: DataSource) {
    this.carts = dataSource.getRepository(Cart);
    this.items = dataSource.getRepository(CartItem);
  }

  /** Each user has one cart, created on first use (race-safe via ON CONFLICT DO NOTHING). */
  async getOrCreate(userId: string): Promise<Cart> {
    await this.carts.createQueryBuilder().insert().values({ userId }).orIgnore().execute();
    return this.carts.findOneByOrFail({ userId });
  }

  /** Cart with items and their products, oldest line first. */
  findWithItems(cartId: string): Promise<Cart> {
    return this.carts.findOneOrFail({
      where: { id: cartId },
      relations: { items: { product: true } },
      order: { items: { createdAt: 'ASC' } },
    });
  }

  findItem(cartId: string, productId: string): Promise<CartItem | null> {
    return this.items.findOneBy({ cartId, productId });
  }

  /** Scoped by cart: another user's line is "not found". */
  findOwnedItem(cartId: string, itemId: string): Promise<CartItem | null> {
    return this.items.findOne({ where: { id: itemId, cartId }, relations: { product: true } });
  }

  async addItem(cartId: string, productId: string, quantity: number): Promise<void> {
    await this.items.insert({ cartId, productId, quantity });
  }

  async setQuantity(itemId: string, quantity: number): Promise<void> {
    await this.items.update(itemId, { quantity });
  }

  async removeItem(cartId: string, itemId: string): Promise<void> {
    await this.items.delete({ id: itemId, cartId });
  }

  async clear(cartId: string): Promise<void> {
    await this.items.delete({ cartId });
  }
}
