# E-commerce Backend

REST API for an e-commerce store, built with **Node.js, TypeScript (strict, ES modules), Express 5, TypeORM and PostgreSQL**.

> Work in progress. The full README (architecture, API summary, security decisions, race-condition results) lands in the final phase.

## Quick start

```bash
cp .env.example .env          # fill in POSTGRES_* and SEED_*_PASSWORD
docker compose up -d postgres
npm install
npm run migration:run
npm run seed
npm run dev                   # http://localhost:3000/health
```

## Scripts

| Script                                                | Purpose                                                                                        |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run dev`                                         | Dev server with watch mode                                                                     |
| `npm run build` / `npm start`                         | Compile to `dist/` and run it                                                                  |
| `npm run lint` / `npm run format`                     | ESLint + Prettier                                                                              |
| `npm test`                                            | Jest + Supertest (uses a separate `<POSTGRES_DB>_test` database)                               |
| `npm run migration:generate -- src/migrations/<Name>` | Generate a migration from entity changes                                                       |
| `npm run migration:run` / `migration:revert`          | Apply / roll back migrations                                                                   |
| `npm run seed`                                        | Idempotent seed: admin, seller (+customer role), customer (+2 addresses), categories, products |

## Data model

UUID primary keys and `created_at` / `updated_at` on every table. The schema is owned by migrations (`synchronize` is always off).

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : "has"
    ROLES ||--o{ USER_ROLES : "granted via"
    USERS ||--o{ ADDRESSES : "saves"
    USERS ||--o{ PRODUCTS : "sells"
    USERS ||--o{ ORDERS : "places"
    USERS ||--o| CARTS : "owns"
    USERS ||--o{ REFRESH_TOKENS : "has"
    CATEGORIES ||--o{ PRODUCTS : "groups"
    CARTS ||--o{ CART_ITEMS : "contains"
    PRODUCTS ||--o{ CART_ITEMS : "in"
    ORDERS ||--o{ ORDER_ITEMS : "contains"
    PRODUCTS ||--o{ ORDER_ITEMS : "in"

    USERS {
        uuid id PK
        varchar email UK "lowercase (CHECK)"
        varchar password_hash "never selected by default"
        varchar name
        boolean is_active
    }
    ROLES {
        uuid id PK
        varchar name UK "customer | seller | admin"
        varchar description
    }
    USER_ROLES {
        uuid id PK
        uuid user_id FK "UNIQUE(user_id, role_id)"
        uuid role_id FK "indexed"
    }
    ADDRESSES {
        uuid id PK
        uuid user_id FK "indexed"
        varchar label "Home, Work, ..."
        boolean is_default "max one per user"
        varchar recipient_name
        varchar phone
        varchar line1
        varchar line2
        varchar city
        varchar state
        varchar postal_code
        char country_code "ISO alpha-2 (CHECK)"
    }
    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        char token_hash UK "SHA-256"
        uuid family_id "indexed"
        timestamptz expires_at
        timestamptz revoked_at
        uuid replaced_by_token_id
        varchar user_agent
        varchar ip
    }
    CATEGORIES {
        uuid id PK
        varchar name UK
        varchar slug UK
    }
    PRODUCTS {
        uuid id PK
        uuid seller_id FK "indexed"
        uuid category_id FK "indexed"
        varchar name
        text description
        numeric price "12,2 CHECK >= 0"
        int stock "CHECK >= 0"
        int version "optimistic lock"
        boolean is_active
        timestamptz deleted_at "soft delete"
    }
    CARTS {
        uuid id PK
        uuid user_id FK,UK
    }
    CART_ITEMS {
        uuid id PK
        uuid cart_id FK
        uuid product_id FK
        int quantity "CHECK > 0, UNIQUE(cart_id, product_id)"
    }
    ORDERS {
        uuid id PK
        uuid user_id FK
        enum status "pending | paid | shipped | delivered | cancelled"
        numeric total_amount "12,2 CHECK >= 0"
    }
    ORDER_ITEMS {
        uuid id PK
        uuid order_id FK
        uuid product_id FK
        int quantity "CHECK > 0"
        numeric unit_price "price snapshot, CHECK >= 0"
    }
```

Integrity rules enforced in the database, not only in code:

- `CHECK` constraints: `stock >= 0`, `price >= 0`, `quantity > 0`, `unit_price >= 0`, `total_amount >= 0`, `email = lower(email)`, `country_code` is two uppercase letters.
- Roles: a user can hold several roles through `user_roles` (unique per user and role). The `roles` rows are reference data inserted by the initial migration, so every environment has them.
- Addresses: a user can save several addresses (`addresses.user_id` foreign key), each with an optional label. A partial unique index (`user_id WHERE is_default`) allows at most one default address per user.
- Indexes: `user_roles(role_id)`, `addresses(user_id)`, `products(category_id)`, `products(seller_id)`, `orders(user_id, created_at)`, `refresh_tokens(user_id)`, `refresh_tokens(family_id)`.
- Foreign keys: deleting a user cascades to their role mappings, addresses, cart and refresh tokens (a role in use cannot be deleted), but is blocked while they have orders or products. Order items keep a `unit_price` snapshot so later price changes never rewrite history.
- Money is `numeric(12,2)` and handled as a string in TypeScript to avoid floating-point drift.
