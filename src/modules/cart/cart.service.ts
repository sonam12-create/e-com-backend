import type { Cart, Product } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import { fromCents, toCents } from '../../shared/money.js';
import type { ProductsRepository } from '../products/products.repository.js';
import type { CartRepository } from './cart.repository.js';
import { MAX_LINE_QUANTITY, type AddCartItemBody, type UpdateCartItemBody } from './cart.schema.js';

export interface CartItemDto {
  id: string;
  productId: string;
  name: string;
  /** Current product price (the price is locked in only at checkout). */
  unitPrice: string;
  quantity: number;
  lineTotal: string;
  /** False when the product was deactivated or there is not enough stock right now. */
  available: boolean;
}

export interface CartDto {
  id: string;
  items: CartItemDto[];
  itemCount: number;
  subtotal: string;
}

function toCartDto(cart: Cart): CartDto {
  const items = cart.items.map((item) => {
    const cents = toCents(item.product.price) * item.quantity;
    return {
      id: item.id,
      productId: item.productId,
      name: item.product.name,
      unitPrice: item.product.price,
      quantity: item.quantity,
      lineTotal: fromCents(cents),
      available: item.product.isActive && item.product.stock >= item.quantity,
      cents,
    };
  });
  return {
    id: cart.id,
    items: items.map(({ cents: _cents, ...dto }) => dto),
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal: fromCents(items.reduce((sum, i) => sum + i.cents, 0)),
  };
}

/** Every method works on the caller's own cart only. */
export class CartService {
  constructor(
    private readonly carts: CartRepository,
    private readonly products: ProductsRepository,
  ) {}

  async get(userId: string): Promise<CartDto> {
    const cart = await this.carts.getOrCreate(userId);
    return toCartDto(await this.carts.findWithItems(cart.id));
  }

  /** Adds a product, or increases its quantity if it is already in the cart. */
  async addItem(userId: string, { productId, quantity }: AddCartItemBody): Promise<CartDto> {
    const product = await this.products.findById(productId);
    if (!product || !product.isActive) throw AppError.notFound('Product not found');

    const cart = await this.carts.getOrCreate(userId);
    const existing = await this.carts.findItem(cart.id, productId);
    const newQuantity = (existing?.quantity ?? 0) + quantity;
    this.assertQuantity(product, newQuantity);

    if (existing) await this.carts.setQuantity(existing.id, newQuantity);
    else await this.carts.addItem(cart.id, productId, quantity);
    return toCartDto(await this.carts.findWithItems(cart.id));
  }

  async updateItem(
    userId: string,
    itemId: string,
    { quantity }: UpdateCartItemBody,
  ): Promise<CartDto> {
    const cart = await this.carts.getOrCreate(userId);
    const item = await this.carts.findOwnedItem(cart.id, itemId);
    if (!item) throw AppError.notFound('Cart item not found');
    this.assertQuantity(item.product, quantity);
    await this.carts.setQuantity(item.id, quantity);
    return toCartDto(await this.carts.findWithItems(cart.id));
  }

  async removeItem(userId: string, itemId: string): Promise<void> {
    const cart = await this.carts.getOrCreate(userId);
    if (!(await this.carts.findOwnedItem(cart.id, itemId))) {
      throw AppError.notFound('Cart item not found');
    }
    await this.carts.removeItem(cart.id, itemId);
  }

  async clear(userId: string): Promise<void> {
    const cart = await this.carts.getOrCreate(userId);
    await this.carts.clear(cart.id);
  }

  /** Early, friendly stock check. The authoritative check happens atomically at checkout. */
  private assertQuantity(product: Product, quantity: number): void {
    if (quantity > MAX_LINE_QUANTITY) {
      throw AppError.badRequest(`At most ${MAX_LINE_QUANTITY} of one product per order`);
    }
    if (quantity > product.stock) throw AppError.conflict('Insufficient stock');
  }
}
