import type { DataSource } from 'typeorm';
import { setupTestDb, teardownTestDb, truncateAll } from './helpers/db.js';
import {
  Address,
  Cart,
  CartItem,
  Category,
  Order,
  OrderItem,
  Product,
  Role,
  User,
  UserRole,
} from '../src/entities/index.js';
import { RoleName } from '../src/shared/constants.js';

describe('database schema', () => {
  let ds: DataSource;
  let seller: User;
  let category: Category;

  beforeAll(async () => {
    ds = await setupTestDb();
  });

  beforeEach(async () => {
    await truncateAll();
    seller = await ds.getRepository(User).save({
      email: 'Seller@Example.com',
      passwordHash: 'x',
      name: 'Seller',
    });
    category = await ds.getRepository(Category).save({ name: 'Books', slug: 'books' });
  });

  afterAll(teardownTestDb);

  const roleId = async (name: RoleName) =>
    (await ds.getRepository(Role).findOneByOrFail({ name })).id;

  it('seeds the customer, seller and admin roles through the migration', async () => {
    const names = (await ds.getRepository(Role).find()).map((r) => r.name).sort();
    expect(names).toEqual(['admin', 'customer', 'seller']);
  });

  it('lets one user hold several roles, but each role only once', async () => {
    const userRoles = ds.getRepository(UserRole);
    await userRoles.save([
      { userId: seller.id, roleId: await roleId(RoleName.SELLER) },
      { userId: seller.id, roleId: await roleId(RoleName.CUSTOMER) },
    ]);

    const loaded = await ds.getRepository(User).findOneOrFail({
      where: { id: seller.id },
      relations: { userRoles: { role: true } },
    });
    expect(loaded.userRoles.map((ur) => ur.role.name).sort()).toEqual(['customer', 'seller']);

    await expect(
      userRoles.insert({ userId: seller.id, roleId: await roleId(RoleName.SELLER) }),
    ).rejects.toThrow(/UQ_user_roles_user_role/);
  });

  it('removes role mappings with the user but blocks deleting a role in use', async () => {
    const sellerRoleId = await roleId(RoleName.SELLER);
    await ds.getRepository(UserRole).save({ userId: seller.id, roleId: sellerRoleId });

    await expect(ds.getRepository(Role).delete(sellerRoleId)).rejects.toThrow(/foreign key/i);

    await ds.getRepository(User).delete(seller.id);
    expect(await ds.getRepository(UserRole).countBy({ roleId: sellerRoleId })).toBe(0);
  });

  const newAddress = (overrides: Partial<Address> = {}) =>
    ds.getRepository(Address).save({
      userId: seller.id,
      recipientName: 'Seller',
      line1: '1 Main St',
      city: 'Pune',
      postalCode: '411001',
      countryCode: 'IN',
      ...overrides,
    });

  it('lets one user keep several addresses with only one default', async () => {
    await newAddress({ label: 'Home', isDefault: true });
    const work = await newAddress({ label: 'Work', line1: '2 Office Rd' });

    const loaded = await ds.getRepository(User).findOneOrFail({
      where: { id: seller.id },
      relations: { addresses: true },
    });
    expect(loaded.addresses).toHaveLength(2);
    expect(loaded.addresses.find((a) => a.isDefault)?.label).toBe('Home');

    // A second default for the same user is rejected by the partial unique index.
    await expect(ds.getRepository(Address).update(work.id, { isDefault: true })).rejects.toThrow(
      /UQ_addresses_one_default_per_user/,
    );
  });

  it('validates the country code and deletes addresses with their user', async () => {
    await expect(newAddress({ countryCode: 'in' })).rejects.toThrow(/CHK_addresses_country_code/);

    await newAddress();
    await ds.getRepository(User).delete(seller.id);
    expect(await ds.getRepository(Address).countBy({ userId: seller.id })).toBe(0);
  });

  const newProduct = (overrides: Partial<Product> = {}) =>
    ds.getRepository(Product).save({
      sellerId: seller.id,
      categoryId: category.id,
      name: 'Book',
      price: '10.00',
      stock: 1,
      ...overrides,
    });

  it('stores emails lowercase and never selects passwordHash by default', async () => {
    const found = await ds.getRepository(User).findOneByOrFail({ id: seller.id });
    expect(found.email).toBe('seller@example.com');
    expect(found.passwordHash).toBeUndefined();
    expect(Object.keys(found)).not.toContain('passwordHash');
  });

  it('rejects duplicate emails regardless of case', async () => {
    await expect(
      ds.getRepository(User).save({ email: 'SELLER@example.com', passwordHash: 'x', name: 'Dup' }),
    ).rejects.toThrow(/unique/i);
  });

  it('enforces stock >= 0 and price >= 0', async () => {
    await expect(newProduct({ stock: -1 })).rejects.toThrow(/CHK_products_stock_non_negative/);
    await expect(newProduct({ price: '-0.01' })).rejects.toThrow(/CHK_products_price_non_negative/);
  });

  it('blocks an atomic decrement that would make stock negative', async () => {
    const product = await newProduct({ stock: 1 });
    await expect(
      ds.query('UPDATE products SET stock = stock - $1 WHERE id = $2', [2, product.id]),
    ).rejects.toThrow(/CHK_products_stock_non_negative/);
  });

  it('enforces quantity > 0 and one row per product per cart', async () => {
    const product = await newProduct();
    const cart = await ds.getRepository(Cart).save({ userId: seller.id });
    const items = ds.getRepository(CartItem);

    await expect(
      items.save({ cartId: cart.id, productId: product.id, quantity: 0 }),
    ).rejects.toThrow(/CHK_cart_items_quantity_positive/);
    await items.save({ cartId: cart.id, productId: product.id, quantity: 1 });
    await expect(
      items.insert({ cartId: cart.id, productId: product.id, quantity: 2 }),
    ).rejects.toThrow(/UQ_cart_items_cart_product/);
  });

  it('soft-deletes products and bumps the version column on update', async () => {
    const product = await newProduct();
    expect(product.version).toBe(1);

    product.stock = 5;
    const updated = await ds.getRepository(Product).save(product);
    expect(updated.version).toBe(2);

    await ds.getRepository(Product).softDelete(product.id);
    expect(await ds.getRepository(Product).findOneBy({ id: product.id })).toBeNull();
    expect(
      await ds.getRepository(Product).findOne({ where: { id: product.id }, withDeleted: true }),
    ).not.toBeNull();
  });

  it('keeps the unit price snapshot on order items', async () => {
    const product = await newProduct({ price: '10.00' });
    const order = await ds.getRepository(Order).save({
      userId: seller.id,
      totalAmount: '20.00',
      shippingAddress: {
        recipientName: 'Seller',
        phone: null,
        line1: '1 Main St',
        line2: null,
        city: 'Pune',
        state: null,
        postalCode: '411001',
        countryCode: 'IN',
      },
    });
    await ds
      .getRepository(OrderItem)
      .save({ orderId: order.id, productId: product.id, quantity: 2, unitPrice: '10.00' });

    await ds.getRepository(Product).update(product.id, { price: '99.00' });

    const item = await ds.getRepository(OrderItem).findOneByOrFail({ orderId: order.id });
    expect(item.unitPrice).toBe('10.00');
    expect(order.status).toBe('pending');
  });
});
