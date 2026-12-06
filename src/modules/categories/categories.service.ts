import type { Category } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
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
  constructor(private readonly categories: CategoriesRepository) {}

  async list(query: ListCategoriesQuery): Promise<Paginated<CategoryDto>> {
    const [rows, total] = await this.categories.list(query);
    return paginate(rows.map(toDto), total, query);
  }

  async get(id: string): Promise<CategoryDto> {
    return toDto(await this.findOrThrow(id));
  }

  async create(body: CreateCategoryBody): Promise<CategoryDto> {
    const slug = body.slug ?? slugify(body.name);
    if (!slug) throw AppError.badRequest('Provide a slug for this name');
    return toDto(await this.categories.create({ name: body.name, slug }));
  }

  async update(id: string, body: UpdateCategoryBody): Promise<CategoryDto> {
    await this.findOrThrow(id);
    await this.categories.update(id, body);
    return toDto(await this.findOrThrow(id));
  }

  async remove(id: string): Promise<void> {
    await this.findOrThrow(id);
    await this.categories.delete(id);
  }

  private async findOrThrow(id: string): Promise<Category> {
    const category = await this.categories.findById(id);
    if (!category) throw AppError.notFound('Category not found');
    return category;
  }
}
