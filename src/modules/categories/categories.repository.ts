import type { DataSource, Repository } from 'typeorm';
import { Category } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import {
  likePattern,
  pgErrorCode,
  PG_FOREIGN_KEY_VIOLATION,
  PG_UNIQUE_VIOLATION,
} from '../../shared/db-errors.js';
import { skipFor, type PageQuery } from '../../shared/pagination.js';

export class CategoriesRepository {
  private readonly categories: Repository<Category>;

  constructor(dataSource: DataSource) {
    this.categories = dataSource.getRepository(Category);
  }

  list(filter: PageQuery & { search?: string }): Promise<[Category[], number]> {
    const qb = this.categories
      .createQueryBuilder('category')
      .orderBy('category.name', 'ASC')
      .skip(skipFor(filter))
      .take(filter.limit);
    if (filter.search) {
      qb.where('category.name ILIKE :term', { term: likePattern(filter.search) });
    }
    return qb.getManyAndCount();
  }

  findById(id: string): Promise<Category | null> {
    return this.categories.findOneBy({ id });
  }

  async exists(id: string): Promise<boolean> {
    return this.categories.existsBy({ id });
  }

  async create(data: { name: string; slug: string }): Promise<Category> {
    try {
      return await this.categories.save(this.categories.create(data));
    } catch (err) {
      throw mapError(err);
    }
  }

  async update(id: string, data: { name?: string; slug?: string }): Promise<void> {
    try {
      await this.categories.update(id, data);
    } catch (err) {
      throw mapError(err);
    }
  }

  async delete(id: string): Promise<void> {
    try {
      await this.categories.delete(id);
    } catch (err) {
      if (pgErrorCode(err) === PG_FOREIGN_KEY_VIOLATION) {
        throw AppError.conflict('Category still has products');
      }
      throw err;
    }
  }
}

function mapError(err: unknown): unknown {
  return pgErrorCode(err) === PG_UNIQUE_VIOLATION
    ? AppError.conflict('A category with this name or slug already exists')
    : err;
}
