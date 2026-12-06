# E-commerce Backend

REST API for an e-commerce store, built with **Node.js, TypeScript (strict, ES modules), Express 5, TypeORM and PostgreSQL**.

> Work in progress. The full README (architecture, API summary, security decisions, race-condition results) lands in the final phase.

## Quick start

```bash
cp .env.example .env          # fill in POSTGRES_*, SEED_*_PASSWORD and the two token secrets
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

## Authentication

| Endpoint              | Auth           | Notes                                                                                         |
| --------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| `POST /auth/register` | public         | `{ email, password, name, role? }`; `role` is `customer` (default) or `seller`, never `admin` |
| `POST /auth/login`    | public         | `{ email, password }`                                                                         |
| `POST /auth/refresh`  | refresh cookie | Rotates the refresh token, returns a new access token                                         |
| `POST /auth/logout`   | refresh cookie | Revokes the refresh token and clears the cookie                                               |
| `GET /auth/me`        | Bearer         | Current user                                                                                  |

Successful register/login/refresh responses return `{ user, accessToken, tokenType: "Bearer", expiresIn }` and set the refresh cookie.

- **Access token**: JWT (HS256, algorithm pinned on verify), 15 min, claims `sub` and `roles` (a user can hold several roles). Sent as `Authorization: Bearer <token>`.
- **Refresh token**: 256-bit random opaque value, 7 days, in an `httpOnly`, `sameSite=strict` cookie scoped to `/auth` (`secure` in production). The database stores only its HMAC-SHA256 (keyed with `REFRESH_TOKEN_SECRET`), never the token itself.
- **Rotation and reuse detection**: every refresh revokes the used token and issues a new one in the same family. Presenting an already-used token revokes the whole family (that login session). A conditional `UPDATE ... WHERE revoked_at IS NULL` makes concurrent refreshes with the same token safe: exactly one wins.
- **Passwords**: bcrypt cost 12, 8 to 72 bytes (bcrypt ignores bytes after 72, so longer passwords are rejected rather than silently truncated).
- **No user enumeration on login**: unknown email, wrong password and inactive account all return the same `401`, and an unknown email still runs one bcrypt comparison so response times match.
- **Authorization**: `authenticate` verifies the JWT; `authorize(...roles)` returns `403` unless the user holds at least one of the roles. Ownership rules (e.g. a seller edits only their own products) are enforced in services.
- Access tokens are stateless, so a deactivated user keeps API access until their current access token expires (at most 15 min); refresh is refused immediately.

## API

Interactive docs (Swagger UI) are served at `/docs`, generated from the same zod schemas that validate requests; the raw OpenAPI 3.1 document is at `/docs/openapi.json`. [`api.http`](api.http) has a ready-to-run request for every endpoint (VS Code REST Client / JetBrains HTTP client).

| Resource   | Endpoints                                                                                                      | Who                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Users      | `GET /users` (paginated, `search`, `role`, `isActive`)                                                         | admin                                                                         |
|            | `GET /users/:id`, `PATCH /users/:id` (name)                                                                    | self or admin                                                                 |
|            | `PUT /users/:id/roles` `{ roles: [...] }`, `PATCH /users/:id/status` `{ isActive }`                            | admin (cannot demote or deactivate themselves; deactivation revokes sessions) |
| Addresses  | `GET/POST /users/me/addresses`, `PATCH/DELETE /users/me/addresses/:id`, `POST /users/me/addresses/:id/default` | any signed-in user, own addresses only (max 20; first one is the default)     |
| Categories | `GET /categories`, `GET /categories/:id`                                                                       | public                                                                        |
|            | `POST`, `PATCH /:id`, `DELETE /:id` (409 while it still has products)                                          | admin                                                                         |
| Products   | `GET /products` (`categoryId`, `sellerId`, `minPrice`, `maxPrice`, `search`, `sort`), `GET /products/:id`      | public (inactive products visible only to their seller and admins)            |
|            | `POST /products`                                                                                               | seller                                                                        |
|            | `PATCH /products/:id`, `DELETE /products/:id` (soft delete, also removed from carts)                           | owning seller or admin                                                        |
| Cart       | `GET /cart`, `POST /cart/items`, `PATCH/DELETE /cart/items/:id`, `DELETE /cart`                                | customer                                                                      |
| Orders     | `POST /orders` `{ addressId? }` (checkout)                                                                     | customer                                                                      |
|            | `GET /orders`, `GET /orders/:id`                                                                               | own orders; sellers see orders containing their products; admins see all      |
|            | `PATCH /orders/:id/status` (forward only: pending → paid → shipped → delivered)                                | seller of an item in the order, or admin                                      |
|            | `POST /orders/:id/cancel` (pending or paid only; restocks)                                                     | order owner or admin                                                          |

- Lists return `{ data, meta: { page, limit, total } }`; `limit` defaults to 20, max 50.
- Errors return `{ error: { code, message, details? } }`; validation errors list every problem with its path (e.g. `body.price`).
- Money is always a string with two decimals (`"19.90"`); prices and totals are computed on the server, never taken from the client.
- **Checkout** runs in one transaction: each cart line decrements stock with `UPDATE ... SET stock = stock - qty WHERE stock >= qty RETURNING price` (also taking the price snapshot), then the order, its items and the address snapshot are inserted and the cart is emptied. If any line cannot be fulfilled everything rolls back with `409 INSUFFICIENT_STOCK`.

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
        varchar shipping_recipient_name "address snapshot"
        varchar shipping_line1
        varchar shipping_city
        varchar shipping_postal_code
        char shipping_country_code "+ phone, line2, state"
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
- Orders copy the shipping address into `shipping_*` columns at checkout, so editing or deleting a saved address never changes past orders.
