import { In, type DataSource, type Repository } from 'typeorm';
import {
  Cart,
  CartItem,
  Order,
  OrderItem,
  Product,
  type ShippingAddress,
} from '../../entities/index.js';
import { OrderStatus } from '../../shared/constants.js';
import { fromCents, toCents } from '../../shared/money.js';
import { skipFor, type PageQuery } from '../../shared/pagination.js';

export type CheckoutResult =
  | { kind: 'created'; orderId: string }
  | { kind: 'empty' }
  | { kind: 'unavailable'; productId: string };

export interface OrderListFilter extends PageQuery {
  /** Restrict to one customer's orders; omit for all (admin). */
  userId?: string;
  /** Restrict to orders with at least one line from this seller's products (incl. deleted ones). */
  sellerId?: string;
  status?: OrderStatus;
}

export class OrdersRepository {
  private readonly orders: Repository<Order>;

  constructor(private readonly dataSource: DataSource) {
    this.orders = dataSource.getRepository(Order);
  }

  /**
   * Checkout in ONE transaction:
   *  0. lock the cart row so concurrent checkouts of one cart run one after the other,
   *  1. read the cart lines in product-id order (a fixed lock order prevents deadlocks),
   *  2. per line, atomically `stock = stock - qty WHERE stock >= qty` and read the price
   *     in the same statement (the price snapshot),
   *  3. insert the order and its items, 4. empty the cart.
   * Any line that cannot be fulfilled rolls everything back.
   */
  async checkout(input: {
    userId: string;
    cartId: string;
    shipping: ShippingAddress;
  }): Promise<CheckoutResult> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        // Serialise checkouts of the same cart (double submit): the second one waits here,
        // then finds the cart already emptied instead of turning it into a second order.
        await manager
          .getRepository(Cart)
          .createQueryBuilder('cart')
          .setLock('pessimistic_write')
          .where('cart.id = :id', { id: input.cartId })
          .getOne();

        const lines = await manager.getRepository(CartItem).find({
          where: { cartId: input.cartId },
          order: { productId: 'ASC' },
        });
        if (lines.length === 0) return { kind: 'empty' };

        const priced: { productId: string; quantity: number; unitPrice: string }[] = [];
        for (const line of lines) {
          const result = await manager
            .createQueryBuilder()
            .update(Product)
            .set({ stock: () => 'stock - :qty' })
            .where('id = :id', { id: line.productId })
            .andWhere('stock >= :qty AND is_active = true AND deleted_at IS NULL')
            .setParameter('qty', line.quantity)
            .returning(['price'])
            .execute();

          if (result.affected !== 1) throw new Unavailable(line.productId);
          const [row] = result.raw as { price: string }[];
          priced.push({
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: row!.price,
          });
        }

        const totalCents = priced.reduce((sum, l) => sum + toCents(l.unitPrice) * l.quantity, 0);
        const order = await manager.getRepository(Order).save(
          manager.create(Order, {
            userId: input.userId,
            status: OrderStatus.PENDING,
            totalAmount: fromCents(totalCents),
            shippingAddress: input.shipping,
          }),
        );
        await manager
          .getRepository(OrderItem)
          .insert(priced.map((line) => ({ ...line, orderId: order.id })));
        await manager.getRepository(CartItem).delete({ cartId: input.cartId });

        return { kind: 'created', orderId: order.id };
      });
    } catch (err) {
      if (err instanceof Unavailable) return { kind: 'unavailable', productId: err.productId };
      throw err;
    }
  }

  /** Order with items and product names (including since-deleted products). */
  findById(id: string): Promise<Order | null> {
    return this.orders.findOne({
      where: { id },
      relations: { items: { product: true } },
      withDeleted: true,
      order: { items: { createdAt: 'ASC' } },
    });
  }

  list(filter: OrderListFilter): Promise<[Order[], number]> {
    const qb = this.orders
      .createQueryBuilder('order')
      .withDeleted()
      .leftJoinAndSelect('order.items', 'item')
      .leftJoinAndSelect('item.product', 'product')
      .orderBy('order.createdAt', 'DESC')
      .addOrderBy('order.id', 'ASC')
      .skip(skipFor(filter))
      .take(filter.limit);
    if (filter.userId) qb.andWhere('order.userId = :userId', { userId: filter.userId });
    if (filter.sellerId) {
      // EXISTS keeps one row per order, so pagination and totals stay correct.
      qb.andWhere(
        `EXISTS (SELECT 1 FROM order_items si INNER JOIN products sp ON sp.id = si.product_id
          WHERE si.order_id = "order"."id" AND sp.seller_id = :sellerId)`,
        { sellerId: filter.sellerId },
      );
    }
    if (filter.status) qb.andWhere('order.status = :status', { status: filter.status });
    return qb.getManyAndCount();
  }

  /** True when at least one line of the order is a product sold by `sellerId`. */
  async containsSellerProduct(orderId: string, sellerId: string): Promise<boolean> {
    return this.dataSource
      .getRepository(OrderItem)
      .createQueryBuilder('item')
      .innerJoin('item.product', 'product')
      .withDeleted()
      .where('item.orderId = :orderId', { orderId })
      .andWhere('product.sellerId = :sellerId', { sellerId })
      .getExists();
  }

  /** Conditional transition: only applies if the order is still in `from`. */
  async transition(id: string, from: OrderStatus, to: OrderStatus): Promise<boolean> {
    const result = await this.orders.update({ id, status: from }, { status: to });
    return result.affected === 1;
  }

  /**
   * Cancels and restocks in one transaction. The conditional status update makes a double
   * cancel (or a cancel racing a status change) restock at most once.
   */
  async cancel(id: string, cancellableFrom: OrderStatus[]): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const result = await manager
        .getRepository(Order)
        .update({ id, status: In(cancellableFrom) }, { status: OrderStatus.CANCELLED });
      if (result.affected !== 1) return false;

      const items = await manager
        .getRepository(OrderItem)
        .find({ where: { orderId: id }, order: { productId: 'ASC' } });
      for (const item of items) {
        await manager
          .createQueryBuilder()
          .update(Product)
          .set({ stock: () => 'stock + :qty' })
          .where('id = :id', { id: item.productId })
          .setParameter('qty', item.quantity)
          .execute();
      }
      return true;
    });
  }
}

/** Internal signal to abort the checkout transaction. */
class Unavailable extends Error {
  constructor(public readonly productId: string) {
    super('Product unavailable');
  }
}
