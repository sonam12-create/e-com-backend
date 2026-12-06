import type { Category } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import type { CacheService } from '../../shared/cache/cache.service.js';
import { CacheNamespace, cacheKeys } from '../../shared/cache/cache-keys.js';
import { paginate, type Paginated } from '../../shared/pagination.js';
import type { CategoriesRepository } from './categories.repository.js';
import {
  slugify,
  type CreateCategoryBody,
  type ListCategoriesQuery,
  type UpdateCategoryBody,
} from './categories.schema.js';

export interface CategoryDto {
  id: string;
  name: string;
  slug: string;
}

const toDto = ({ id, name, slug }: Category): CategoryDto => ({ id, name, slug });

export class CategoriesService {
  constructor(
    private readonly categories: CategoriesRepository,
    private readonly cache: CacheService,
  ) {}

  async list(query: ListCategoriesQuery): Promise<Paginated<CategoryDto>> {
    const version = await this.cache.version(CacheNamespace.CATEGORIES);
    return this.cache.wrap(cacheKeys.categoryList(version, query), async () => {
      const [rows, total] = await this.categories.list(query);
      return paginate(rows.map(toDto), total, query);
    });
  }

  async get(id: string): Promise<CategoryDto> {
    const category = await this.cache.wrap(cacheKeys.category(id), async () => {
      const row = await this.categories.findById(id);
      return row ? toDto(row) : null;
    });
    if (!category) throw AppError.notFound('Category not found');
    return category;
  }

  async create(body: CreateCategoryBody): Promise<CategoryDto> {
    const slug = body.slug ?? slugify(body.name);
    if (!slug) throw AppError.badRequest('Provide a slug for this name');
    const category = toDto(await this.categories.create({ name: body.name, slug }));
    await this.cache.bumpVersion(CacheNamespace.CATEGORIES);
    return category;
  }

  async update(id: string, body: UpdateCategoryBody): Promise<CategoryDto> {
    await this.findOrThrow(id);
    await this.categories.update(id, body);
    // Products embed their category's name and slug, so their cached copies go too.
    await this.cache.del(cacheKeys.category(id));
    await this.cache.delByPrefix(cacheKeys.productPrefix);
    await this.cache.bumpVersion(CacheNamespace.CATEGORIES, CacheNamespace.PRODUCTS);
    return toDto(await this.findOrThrow(id));
  }

  /** Refused (409) while products still use the category, so product caches are unaffected. */
  async remove(id: string): Promise<void> {
    await this.findOrThrow(id);
    await this.categories.delete(id);
    await this.cache.del(cacheKeys.category(id));
    await this.cache.bumpVersion(CacheNamespace.CATEGORIES);
  }

  private async findOrThrow(id: string): Promise<Category> {
    const category = await this.categories.findById(id);
    if (!category) throw AppError.notFound('Category not found');
    return category;
  }
}
