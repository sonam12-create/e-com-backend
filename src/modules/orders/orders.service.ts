import { createHash } from 'node:crypto';
import type { Address, Order, ShippingAddress } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import type { CacheService } from '../../shared/cache/cache.service.js';
import { invalidateProducts } from '../../shared/cache/cache-keys.js';
import type { IdempotencyStore } from '../../shared/idempotency/idempotency.store.js';
import { OrderStatus, RoleName } from '../../shared/constants.js';
import { paginate, type Paginated } from '../../shared/pagination.js';
import type { AuthUser } from '../../shared/types.js';
import type { AddressesRepository } from '../addresses/addresses.repository.js';
import type { CartRepository } from '../cart/cart.repository.js';
import { toOrderDto, type OrderDto } from './orders.dto.js';
import type { OrdersRepository } from './orders.repository.js';
import type { CreateOrderBody, ListOrdersQuery, UpdateOrderStatusBody } from './orders.schema.js';

/** The only allowed forward moves: status -> the status it must currently be in. */
const PREVIOUS_STATUS: Record<UpdateOrderStatusBody['status'], OrderStatus> = {
  [OrderStatus.PAID]: OrderStatus.PENDING,
  [OrderStatus.SHIPPED]: OrderStatus.PAID,
  [OrderStatus.DELIVERED]: OrderStatus.SHIPPED,
};

/** Orders can be cancelled until they ship. */
const CANCELLABLE = [OrderStatus.PENDING, OrderStatus.PAID];

const isAdmin = (actor: AuthUser) => actor.roles.includes(RoleName.ADMIN);
const isSeller = (actor: AuthUser) => actor.roles.includes(RoleName.SELLER);

const snapshot = (a: Address): ShippingAddress => ({
  recipientName: a.recipientName,
  phone: a.phone,
  line1: a.line1,
  line2: a.line2,
  city: a.city,
  state: a.state,
  postalCode: a.postalCode,
  countryCode: a.countryCode,
});

export interface CheckoutOutcome {
  order: OrderDto;
  /** True when this is the stored response of an earlier request with the same key. */
  replayed: boolean;
}

export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly carts: CartRepository,
    private readonly addresses: AddressesRepository,
    private readonly cache: CacheService,
    private readonly idempotency: IdempotencyStore,
  ) {}

  /**
   * Customer checkout. With an Idempotency-Key, a retry (same user, key and body) gets the
   * original order back instead of placing a second one; a failed attempt frees the key.
   */
  async checkout(
    actor: AuthUser,
    body: CreateOrderBody,
    idempotencyKey?: string,
  ): Promise<CheckoutOutcome> {
    if (!idempotencyKey) return { order: await this.placeOrder(actor, body), replayed: false };

    const key = `orders:${actor.id}:${idempotencyKey}`;
    const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    let existing;
    try {
      existing = await this.idempotency.begin<OrderDto>(key, fingerprint);
    } catch {
      // Without the store we cannot promise "at most once", so refuse rather than risk it.
      throw new AppError(503, 'IDEMPOTENCY_UNAVAILABLE', 'Please retry shortly');
    }

    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new AppError(
          422,
          'IDEMPOTENCY_KEY_REUSED',
          'This Idempotency-Key was used with a different request body',
        );
      }
      if (existing.state === 'pending') {
        throw new AppError(
          409,
          'IDEMPOTENCY_IN_PROGRESS',
          'A request with this Idempotency-Key is still being processed',
        );
      }
      return { order: existing.response, replayed: true };
    }

    try {
      const order = await this.placeOrder(actor, body);
      await this.idempotency.complete(key, fingerprint, order);
      return { order, replayed: false };
    } catch (err) {
      await this.idempotency.release(key);
      throw err;
    }
  }

  /** Prices and total are computed server-side from the caller's own cart. */
  private async placeOrder(actor: AuthUser, body: CreateOrderBody): Promise<OrderDto> {
    const address = body.addressId
      ? await this.addresses.findOwned(actor.id, body.addressId)
      : await this.addresses.findDefault(actor.id);
    if (!address) {
      throw body.addressId
        ? AppError.notFound('Address not found')
        : AppError.badRequest('Add a shipping address or pass addressId');
    }

    const cart = await this.carts.getOrCreate(actor.id);
    const result = await this.orders.checkout({
      userId: actor.id,
      cartId: cart.id,
      shipping: snapshot(address),
    });

    if (result.kind === 'empty') throw AppError.badRequest('Your cart is empty');
    if (result.kind === 'unavailable') {
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'Insufficient stock', [
        { path: 'productId', message: result.productId },
      ]);
    }
    const order = toOrderDto((await this.orders.findById(result.orderId))!);
    // Stock changed: drop cached product data (after commit, never inside the transaction).
    await invalidateProducts(
      this.cache,
      order.items.map((item) => item.productId),
    );
    return order;
  }

  /** Admins see every order; everyone else sees the orders they placed. */
  async list(actor: AuthUser, query: ListOrdersQuery): Promise<Paginated<OrderDto>> {
    const [rows, total] = await this.orders.list({
      ...query,
      userId: isAdmin(actor) ? undefined : actor.id,
    });
    return paginate(rows.map(toOrderDto), total, query);
  }

  /**
   * Orders a seller has to fulfil: every order with at least one of their products, newest
   * first, in the same shape as GET /orders/:id (which already shows sellers the whole order).
   */
  async listSelling(actor: AuthUser, query: ListOrdersQuery): Promise<Paginated<OrderDto>> {
    const [rows, total] = await this.orders.list({ ...query, sellerId: actor.id });
    return paginate(rows.map(toOrderDto), total, query);
  }

  async get(actor: AuthUser, id: string): Promise<OrderDto> {
    return toOrderDto(await this.findVisibleOrThrow(actor, id));
  }

  /** Seller (for orders containing their products) or admin. Forward-only transitions. */
  async updateStatus(
    actor: AuthUser,
    id: string,
    { status }: UpdateOrderStatusBody,
  ): Promise<OrderDto> {
    const order = await this.findVisibleOrThrow(actor, id);
    if (!isAdmin(actor) && !(await this.orders.containsSellerProduct(id, actor.id))) {
      throw AppError.forbidden('You can only update orders containing your products');
    }

    const from = PREVIOUS_STATUS[status];
    if (order.status !== from || !(await this.orders.transition(id, from, status))) {
      throw AppError.conflict(`Cannot change status from ${order.status} to ${status}`);
    }
    return toOrderDto((await this.orders.findById(id))!);
  }

  /** The customer who placed it, or an admin. Restocks every item. */
  async cancel(actor: AuthUser, id: string): Promise<OrderDto> {
    const order = await this.findVisibleOrThrow(actor, id);
    if (order.userId !== actor.id && !isAdmin(actor)) {
      throw AppError.forbidden('Only the customer or an admin can cancel this order');
    }
    if (!(await this.orders.cancel(id, CANCELLABLE))) {
      throw AppError.conflict(`Cannot cancel an order that is ${order.status}`);
    }
    await invalidateProducts(
      this.cache,
      order.items.map((item) => item.productId),
    );
    return toOrderDto((await this.orders.findById(id))!);
  }

  /** Visible to: the customer, admins, and sellers with a product in the order. Else 404. */
  private async findVisibleOrThrow(actor: AuthUser, id: string): Promise<Order> {
    const order = await this.orders.findById(id);
    const visible =
      !!order &&
      (order.userId === actor.id ||
        isAdmin(actor) ||
        (isSeller(actor) && (await this.orders.containsSellerProduct(id, actor.id))));
    if (!visible) throw AppError.notFound('Order not found');
    return order;
  }
}
