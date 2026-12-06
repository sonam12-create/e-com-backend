import type { Order } from '../../entities/index.js';
import type { OrderStatus } from '../../shared/constants.js';
import { fromCents, toCents } from '../../shared/money.js';

export interface OrderDto {
  id: string;
  userId: string;
  status: OrderStatus;
  totalAmount: string;
  shippingAddress: {
    recipientName: string;
    phone: string | null;
    line1: string;
    line2: string | null;
    city: string;
    state: string | null;
    postalCode: string;
    countryCode: string;
  };
  items: {
    productId: string;
    productName: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

export const toOrderDto = (order: Order): OrderDto => ({
  id: order.id,
  userId: order.userId,
  status: order.status,
  totalAmount: order.totalAmount,
  shippingAddress: { ...order.shippingAddress },
  items: (order.items ?? []).map((item) => ({
    productId: item.productId,
    productName: item.product?.name ?? 'Unavailable product',
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    lineTotal: fromCents(toCents(item.unitPrice) * item.quantity),
  })),
  createdAt: order.createdAt.toISOString(),
  updatedAt: order.updatedAt.toISOString(),
});
