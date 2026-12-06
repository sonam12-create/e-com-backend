import type { Address, Order, ShippingAddress } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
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

export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly carts: CartRepository,
    private readonly addresses: AddressesRepository,
  ) {}

  /** Customer checkout from their own cart. Prices and total are computed server-side. */
  async checkout(actor: AuthUser, body: CreateOrderBody): Promise<OrderDto> {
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
    return toOrderDto((await this.orders.findById(result.orderId))!);
  }

  /** Admins see every order; everyone else sees the orders they placed. */
  async list(actor: AuthUser, query: ListOrdersQuery): Promise<Paginated<OrderDto>> {
    const [rows, total] = await this.orders.list({
      ...query,
      userId: isAdmin(actor) ? undefined : actor.id,
    });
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
