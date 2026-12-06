import type { Product } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import type { CacheService } from '../../shared/cache/cache.service.js';
import { CacheNamespace, cacheKeys, invalidateProducts } from '../../shared/cache/cache-keys.js';
import { RoleName } from '../../shared/constants.js';
import { paginate, type Paginated } from '../../shared/pagination.js';
import type { AuthUser } from '../../shared/types.js';
import type { CategoriesRepository } from '../categories/categories.repository.js';
import type { ProductsRepository } from './products.repository.js';
import type { CreateProductBody, ListProductsQuery, UpdateProductBody } from './products.schema.js';

export interface ProductDto {
  id: string;
  name: string;
  description: string;
  /** Decimal string, e.g. "19.99". */
  price: string;
  stock: number;
  isActive: boolean;
  sellerId: string;
  category: { id: string; name: string; slug: string };
  createdAt: string;
  updatedAt: string;
}

export const toProductDto = (p: Product): ProductDto => ({
  id: p.id,
  name: p.name,
  description: p.description,
  price: p.price,
  stock: p.stock,
  isActive: p.isActive,
  sellerId: p.sellerId,
  category: { id: p.category.id, name: p.category.name, slug: p.category.slug },
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

const canManage = (actor: AuthUser | undefined, product: { sellerId: string }): boolean =>
  !!actor && (actor.roles.includes(RoleName.ADMIN) || product.sellerId === actor.id);

export class ProductsService {
  constructor(
    private readonly products: ProductsRepository,
    private readonly categories: CategoriesRepository,
    private readonly cache: CacheService,
  ) {}

  /** Cached per query; any product write bumps the namespace version, retiring every list. */
  async list(query: ListProductsQuery): Promise<Paginated<ProductDto>> {
    const version = await this.cache.version(CacheNamespace.PRODUCTS);
    return this.cache.wrap(cacheKeys.productList(version, query), async () => {
      const [rows, total] = await this.products.listActive(query);
      return paginate(rows.map(toProductDto), total, query);
    });
  }

  /** Inactive products are visible only to their seller and admins (404 for everyone else). */
  async get(actor: AuthUser | undefined, id: string): Promise<ProductDto> {
    const product = await this.cache.wrap(cacheKeys.product(id), async () => {
      const row = await this.products.findById(id);
      return row ? toProductDto(row) : null;
    });
    if (!product || (!product.isActive && !canManage(actor, product))) {
      throw AppError.notFound('Product not found');
    }
    return product;
  }

  /** Seller only (route). The seller is always the caller, never taken from the body. */
  async create(actor: AuthUser, body: CreateProductBody): Promise<ProductDto> {
    await this.assertCategoryExists(body.categoryId);
    const product = toProductDto(await this.products.create(actor.id, body));
    await this.cache.bumpVersion(CacheNamespace.PRODUCTS);
    return product;
  }

  /** Owner seller or admin. */
  async update(actor: AuthUser, id: string, body: UpdateProductBody): Promise<ProductDto> {
    await this.findManageableOrThrow(actor, id);
    if (body.categoryId) await this.assertCategoryExists(body.categoryId);
    await this.products.update(id, body);
    await invalidateProducts(this.cache, [id]);
    return toProductDto((await this.products.findById(id))!);
  }

  /** Owner seller or admin. Soft delete. */
  async remove(actor: AuthUser, id: string): Promise<void> {
    await this.findManageableOrThrow(actor, id);
    await this.products.softDelete(id);
    await invalidateProducts(this.cache, [id]);
  }

  private async findManageableOrThrow(actor: AuthUser, id: string): Promise<Product> {
    const product = await this.products.findById(id);
    if (!product) throw AppError.notFound('Product not found');
    if (!canManage(actor, product)) {
      throw AppError.forbidden('You can only manage your own products');
    }
    return product;
  }

  private async assertCategoryExists(categoryId: string): Promise<void> {
    if (!(await this.categories.exists(categoryId))) {
      throw AppError.badRequest('Category does not exist', [
        { path: 'body.categoryId', message: 'Unknown category' },
      ]);
    }
  }
}
