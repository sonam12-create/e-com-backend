import 'reflect-metadata';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { AppDataSource } from './config/data-source.js';
import { Address, Category, Product, Role, User, UserRole } from './entities/index.js';
import { BCRYPT_ROUNDS, RoleName } from './shared/constants.js';
import { logger } from './shared/logger.js';

/** Seed-only settings. Passwords must come from env; nothing is hardcoded. */
const seedEnv = z
  .object({
    SEED_ADMIN_EMAIL: z.email().default('admin@example.com'),
    SEED_ADMIN_PASSWORD: z.string().min(8),
    SEED_SELLER_EMAIL: z.email().default('seller@example.com'),
    SEED_SELLER_PASSWORD: z.string().min(8),
    SEED_CUSTOMER_EMAIL: z.email().default('customer@example.com'),
    SEED_CUSTOMER_PASSWORD: z.string().min(8),
  })
  .parse(process.env);

const CATEGORIES = [
  { name: 'Electronics', slug: 'electronics' },
  { name: 'Books', slug: 'books' },
  { name: 'Home & Kitchen', slug: 'home-kitchen' },
];

const PRODUCTS = [
  { category: 'electronics', name: 'Wireless Headphones', price: '79.99', stock: 25 },
  { category: 'electronics', name: 'USB-C Charger 65W', price: '34.50', stock: 100 },
  { category: 'books', name: 'Designing Data-Intensive Applications', price: '45.00', stock: 10 },
  { category: 'books', name: 'The Pragmatic Programmer', price: '39.95', stock: 15 },
  { category: 'home-kitchen', name: 'French Press 1L', price: '24.99', stock: 40 },
];

const ADDRESSES = [
  {
    label: 'Home',
    isDefault: true,
    line1: '221B Baker Street',
    city: 'London',
    postalCode: 'NW1 6XE',
    countryCode: 'GB',
  },
  {
    label: 'Work',
    isDefault: false,
    line1: '1 Market Street',
    line2: 'Floor 4',
    city: 'San Francisco',
    state: 'CA',
    postalCode: '94105',
    countryCode: 'US',
  },
];

async function seed(): Promise<void> {
  await AppDataSource.initialize();

  await AppDataSource.transaction(async (manager) => {
    const users = manager.getRepository(User);
    const userRoles = manager.getRepository(UserRole);

    // Roles are reference data created by the initial migration.
    const roles = await manager.getRepository(Role).find();
    const roleId = (name: RoleName): string => {
      const role = roles.find((r) => r.name === name);
      if (!role) throw new Error(`Role "${name}" missing: run migrations first`);
      return role.id;
    };

    const upsertUser = async (
      email: string,
      password: string,
      name: string,
      roleNames: RoleName[],
    ) => {
      let user = await users.findOneBy({ email: email.toLowerCase() });
      if (!user) {
        const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
        user = await users.save(users.create({ email, passwordHash, name }));
      }
      await userRoles.upsert(
        roleNames.map((r) => ({ userId: user.id, roleId: roleId(r) })),
        ['userId', 'roleId'],
      );
      return user;
    };

    await upsertUser(seedEnv.SEED_ADMIN_EMAIL, seedEnv.SEED_ADMIN_PASSWORD, 'Admin', [
      RoleName.ADMIN,
    ]);
    // The demo seller also shops, showing a user with more than one role.
    const seller = await upsertUser(
      seedEnv.SEED_SELLER_EMAIL,
      seedEnv.SEED_SELLER_PASSWORD,
      'Demo Seller',
      [RoleName.SELLER, RoleName.CUSTOMER],
    );
    const customer = await upsertUser(
      seedEnv.SEED_CUSTOMER_EMAIL,
      seedEnv.SEED_CUSTOMER_PASSWORD,
      'Demo Customer',
      [RoleName.CUSTOMER],
    );

    // Two saved addresses for the customer; "Home" is the default.
    const addressRepo = manager.getRepository(Address);
    if ((await addressRepo.countBy({ userId: customer.id })) === 0) {
      await addressRepo.save(
        ADDRESSES.map((a) =>
          addressRepo.create({ ...a, userId: customer.id, recipientName: customer.name }),
        ),
      );
    }

    const categoryRepo = manager.getRepository(Category);
    await categoryRepo.upsert(CATEGORIES, ['slug']);
    const categories = await categoryRepo.find();
    const bySlug = new Map(categories.map((c) => [c.slug, c.id]));

    const productRepo = manager.getRepository(Product);
    if ((await productRepo.countBy({ sellerId: seller.id })) === 0) {
      await productRepo.save(
        PRODUCTS.map(({ category, ...p }) =>
          productRepo.create({
            ...p,
            description: `${p.name} (seed data)`,
            sellerId: seller.id,
            categoryId: bySlug.get(category)!,
          }),
        ),
      );
    }
  });

  logger.info('Seed completed');
}

seed()
  .catch((err) => {
    logger.error({ err }, 'Seed failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  });
