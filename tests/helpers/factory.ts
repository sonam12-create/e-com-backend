import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { Address, Category, Product, Role, User, UserRole } from '../../src/entities/index.js';
import { TokenService } from '../../src/modules/auth/token.service.js';
import { RoleName } from '../../src/shared/constants.js';

/**
 * Fast test data: users are inserted directly (no bcrypt) and get a real signed access token.
 * The full register/login flow is covered by auth.test.ts.
 */
export function factory(ds: DataSource) {
  const tokens = new TokenService({
    accessSecret: process.env.ACCESS_TOKEN_SECRET!,
    refreshSecret: process.env.REFRESH_TOKEN_SECRET!,
    accessTtlSeconds: 900,
    refreshTtlDays: 7,
  });

  async function user(roles: RoleName[] = [RoleName.CUSTOMER], overrides: Partial<User> = {}) {
    const saved = await ds.getRepository(User).save({
      email: `${roles.join('-')}-${randomUUID().slice(0, 8)}@example.com`,
      passwordHash: 'not-used-in-these-tests',
      name: `Test ${roles.join(' ')}`,
      ...overrides,
    });
    const roleRows = await ds.getRepository(Role).find();
    await ds.getRepository(UserRole).insert(
      roles.map((name) => ({
        userId: saved.id,
        roleId: roleRows.find((r) => r.name === name)!.id,
      })),
    );
    const token = tokens.signAccessToken({ id: saved.id, roles });
    return { ...saved, roles, auth: `Bearer ${token}` };
  }

  const category = (overrides: Partial<Category> = {}) => {
    const suffix = randomUUID().slice(0, 8);
    return ds.getRepository(Category).save({
      name: `Category ${suffix}`,
      slug: `category-${suffix}`,
      ...overrides,
    });
  };

  async function product(sellerId: string, overrides: Partial<Product> = {}) {
    const categoryId = overrides.categoryId ?? (await category()).id;
    return ds.getRepository(Product).save({
      sellerId,
      categoryId,
      name: `Product ${randomUUID().slice(0, 8)}`,
      description: 'A test product',
      price: '10.00',
      stock: 10,
      ...overrides,
    });
  }

  const address = (userId: string, overrides: Partial<Address> = {}) =>
    ds.getRepository(Address).save({
      userId,
      recipientName: 'Test Person',
      line1: '1 Test Street',
      city: 'Pune',
      postalCode: '411001',
      countryCode: 'IN',
      isDefault: true,
      ...overrides,
    });

  return { user, category, product, address, tokens };
}

export const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
