import type { DataSource, Repository } from 'typeorm';
import { CartItem, Product } from '../../entities/index.js';
import { likePattern } from '../../shared/db-errors.js';
import { skipFor } from '../../shared/pagination.js';
import type { ListProductsQuery } from './products.schema.js';

/** Sort options map to fixed columns: user input never becomes SQL. */
const SORTS: Record<ListProductsQuery['sort'], [string, 'ASC' | 'DESC']> = {
  newest: ['product.createdAt', 'DESC'],
  price_asc: ['product.price', 'ASC'],
  price_desc: ['product.price', 'DESC'],
  name: ['product.name', 'ASC'],
};

export type ProductData = Partial<
  Pick<Product, 'categoryId' | 'name' | 'description' | 'price' | 'stock' | 'isActive'>
>;

export class ProductsRepository {
  private readonly products: Repository<Product>;

  constructor(private readonly dataSource: DataSource) {
    this.products = dataSource.getRepository(Product);
  }

  /** Public catalogue: active, not soft-deleted products only. */
  listActive(query: ListProductsQuery): Promise<[Product[], number]> {
    const [column, direction] = SORTS[query.sort];
    const qb = this.products
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.category', 'category')
      .where('product.isActive = true')
      .orderBy(column, direction)
      .addOrderBy('product.id', 'ASC')
      .skip(skipFor(query))
      .take(query.limit);

    if (query.categoryId) qb.andWhere('product.categoryId = :categoryId', query);
    if (query.sellerId) qb.andWhere('product.sellerId = :sellerId', query);
    if (query.minPrice) qb.andWhere('product.price >= :minPrice', query);
    if (query.maxPrice) qb.andWhere('product.price <= :maxPrice', query);
    if (query.search) {
      qb.andWhere('(product.name ILIKE :term OR product.description ILIKE :term)', {
        term: likePattern(query.search),
      });
    }
    return qb.getManyAndCount();
  }

  /** Includes inactive products (soft-deleted ones are excluded automatically). */
  findById(id: string): Promise<Product | null> {
    return this.products.findOne({ where: { id }, relations: { category: true } });
  }

  async create(sellerId: string, data: ProductData): Promise<Product> {
    const saved = await this.products.save(this.products.create({ ...data, sellerId }));
    return (await this.findById(saved.id))!;
  }

  async update(id: string, data: ProductData): Promise<void> {
    // save() (not update()) so the @VersionColumn is bumped.
    const product = await this.products.findOneByOrFail({ id });
    await this.products.save(this.products.merge(product, data));
  }

  /** Soft-deletes the product and removes it from every cart, atomically. */
  async softDelete(id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(Product).softDelete(id);
      await manager.getRepository(CartItem).delete({ productId: id });
    });
  }
}
