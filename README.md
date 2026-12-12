# E-commerce Backend

[![CI](https://github.com/sonam12-create/e-com-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/sonam12-create/e-com-backend/actions/workflows/ci.yml)

REST API for an e-commerce store, built with **Node.js 22, TypeScript (strict, ES modules), Express 5, TypeORM, PostgreSQL and Redis**.

Customers browse a catalogue, keep a cart and check out into orders; sellers list products and fulfil orders; admins manage users, roles and categories. The focus is backend fundamentals done properly:

- **Correct under concurrency**: checkout never oversells, proven by a test where 100 buyers race for the last 10 units.
- **Secure auth**: short-lived JWTs, rotating refresh tokens with reuse detection, bcrypt, rate-limited login.
- **Layered and testable**: routes → controller → service → repository with constructor injection; 103 integration tests plus race tests on real Postgres and Redis.
- **Production-ready**: Redis cache-aside with stampede protection, sliding-window rate limits, idempotent checkout, migrations only, Docker image, CI.

## Architecture

```mermaid
flowchart LR
    client([Client]) -->|HTTPS| mw

    subgraph api[Express API]
        mw[helmet · CORS · JSON 10 kb · pino-http<br/>rate limiter · authenticate / authorize · zod validate]
        mw --> routes[Routes] --> controllers[Controllers]
        controllers --> services[Services<br/>business rules · ownership checks]
        services --> repos[Repositories]
        services -. CacheService / IdempotencyStore interfaces .-> redisAdapters[Redis adapters]
        mw -. sliding-window Lua .-> redisAdapters
    end

    repos -->|TypeORM, parameterised SQL,<br/>transactions| pg[(PostgreSQL 16)]
    redisAdapters -->|ioredis| redis[(Redis 7)]
```

- **Routes** wire middleware only. **Controllers** read the request and shape the response. **Services** hold business logic and never see `req`/`res`. **Repositories** own all database access.
- Everything is created in one composition root (`src/app.ts`) and passed in through constructors, so no service imports Redis or the DataSource. Tests build the same app against a test database.
- One `AppError` type and a central error handler: clients get `{ error: { code, message, details? } }` and never a stack trace or SQL error.

```
src/
  config/       env (zod, fail fast), data source, redis client, rate-limit tiers
  entities/     TypeORM entities          migrations/   explicit migration list
  middleware/   authenticate, authorize, validate, rate limiter, error handler
  modules/<x>/  routes · controller · service · repository · schema (zod) · dto
  shared/       AppError, logger, cache, idempotency store, pagination, money
  docs/         OpenAPI document generated from the zod schemas
  app.ts        composition root (no listen)     server.ts   boot + graceful shutdown
```

## Getting started

### With Docker (everything in containers)

```bash
cp .env.example .env    # fill in POSTGRES_*, REDIS_PASSWORD, SEED_*_PASSWORD and the two token secrets
docker compose up -d --build                          # postgres, redis and the API (waits for healthy DB + Redis)
docker compose run --rm api npm run migration:run:prod
docker compose run --rm api npm run seed:prod         # optional demo data
curl http://localhost:3000/health                     # API_PORT in .env changes the host port
```

Open http://localhost:3000/docs for the interactive API docs. The image is a multi-stage build (compiled JS and production dependencies only) that runs as the unprivileged `node` user, with a Docker healthcheck on `/health`. Migrations are an explicit step rather than run on boot, so several API replicas never race to migrate.

### Local development

```bash
cp .env.example .env
docker compose up -d postgres redis
npm install
npm run migration:run
npm run seed
npm run dev             # http://localhost:3000/health, restarts on change
```

Generate secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.

### Environment variables

Validated with zod at boot: the process exits with a list of the invalid variable names (never their values).

| Variable                                              | Default                  | Notes                                                                             |
| ----------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------- |
| `NODE_ENV`                                            | `development`            | `development`, `test` or `production` (the Docker image sets `production`)        |
| `PORT`                                                | `3000`                   | HTTP port inside the process/container                                            |
| `API_PORT`                                            | `3000`                   | Host port for the compose `api` service                                           |
| `LOG_LEVEL`                                           | `info`                   | pino level; pretty logs in development, JSON otherwise                            |
| `CORS_ORIGINS`                                        | empty                    | Comma-separated browser origins allowed to call the API                           |
| `TRUST_PROXY`                                         | `false`                  | Express `trust proxy`: `false`, `true`, a hop count such as `1`, or a subnet list |
| `POSTGRES_HOST` / `POSTGRES_PORT`                     | `localhost` / `5432`     | Compose overrides the host to `postgres` for the API container                    |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | required                 | Shared with the Postgres container                                                |
| `POSTGRES_TEST_DB`                                    | `<POSTGRES_DB>_test`     | Database used by the tests (created automatically)                                |
| `REDIS_HOST` / `REDIS_PORT`                           | `localhost` / `6379`     | Compose overrides the host to `redis` for the API container                       |
| `REDIS_PASSWORD`                                      | required by compose      | Passed to `redis-server --requirepass`                                            |
| `REDIS_DB` / `REDIS_TEST_DB`                          | `0` / `1`                | Logical databases for the app and the tests                                       |
| `POSTGRES_SSL` / `POSTGRES_POOL_MAX`                  | `false` / `10`           | TLS to Postgres (hosted databases) and pool size per process (3 on Vercel)        |
| `REDIS_TLS`                                           | `false`                  | TLS to Redis (Upstash)                                                            |
| `REFRESH_COOKIE_PATH`                                 | `/auth`                  | `/api/auth` when the frontend proxies the API under `/api`                        |
| `CACHE_TTL_SECONDS`                                   | `120`                    | 60 to 300; a random jitter of up to 10 % is added                                 |
| `RATE_LIMIT_ENABLED`                                  | `true`                   | Turn the rate limiter off (the tests do)                                          |
| `ACCESS_TOKEN_SECRET` / `REFRESH_TOKEN_SECRET`        | required                 | At least 32 characters each, and different from each other                        |
| `ACCESS_TOKEN_TTL_SECONDS` / `REFRESH_TOKEN_TTL_DAYS` | `900` / `7`              | Token lifetimes                                                                   |
| `SEED_{ADMIN,SELLER,CUSTOMER}_EMAIL`                  | `admin@example.com`, ... | Seed accounts                                                                     |
| `SEED_{ADMIN,SELLER,CUSTOMER}_PASSWORD`               | required for `seed`      | At least 8 characters; never hardcoded                                            |

## Scripts

| Script                                                | Purpose                                                                                                                                                                                                   |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                         | Dev server with watch mode                                                                                                                                                                                |
| `npm run build` / `npm start`                         | Compile to `dist/` and run it                                                                                                                                                                             |
| `npm run lint` / `npm run format`                     | ESLint + Prettier                                                                                                                                                                                         |
| `npm test`                                            | Jest + Supertest (separate `<POSTGRES_DB>_test` database and Redis logical database 1)                                                                                                                    |
| `npm run test:race`                                   | Concurrency proof: 100 parallel buyers for the last 10 units, double submits, idempotency                                                                                                                 |
| `npm run migration:generate -- src/migrations/<Name>` | Generate a migration from entity changes                                                                                                                                                                  |
| `npm run migration:run` / `migration:revert`          | Apply / roll back migrations                                                                                                                                                                              |
| `npm run seed`                                        | Idempotent seed: admin, seller (+customer role), customer (+2 addresses), categories, products                                                                                                            |
| `npm run seed:demo`                                   | Development only: 1000 demo users (`*@demo.example.com`, password `DEMO_USER_PASSWORD`) with roles, addresses, products, a year of orders and open carts. `-- --users=N`, `-- --reset`, `-- --reset-only` |
| `npm run migration:run:prod` / `seed:prod`            | Same, from the compiled `dist/` (used inside the Docker image)                                                                                                                                            |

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
|            | `GET /orders`, `GET /orders/:id`                                                                               | list: own orders (admin: all); one order: also a seller of an item            |
|            | `GET /orders/selling?status=` (orders containing my products, newest first)                                    | seller                                                                        |
|            | `PATCH /orders/:id/status` (forward only: pending → paid → shipped → delivered)                                | seller of an item in the order, or admin                                      |
|            | `POST /orders/:id/cancel` (pending or paid only; restocks)                                                     | order owner or admin                                                          |

- Lists return `{ data, meta: { page, limit, total } }`; `limit` defaults to 20, max 50.
- Errors return `{ error: { code, message, details? } }`; validation errors list every problem with its path (e.g. `body.price`).
- Money is always a string with two decimals (`"19.90"`); prices and totals are computed on the server, never taken from the client.
- **Checkout** runs in one transaction: each cart line decrements stock with `UPDATE ... SET stock = stock - qty WHERE stock >= qty RETURNING price` (also taking the price snapshot), then the order, its items and the address snapshot are inserted and the cart is emptied. If any line cannot be fulfilled everything rolls back with `409 INSUFFICIENT_STOCK`.

## Redis: caching, rate limiting, idempotency

One ioredis client is created at boot and injected into a `CacheService`, the rate limiter and the idempotency store; services depend on interfaces, never on Redis. Redis being down never takes the API down: the cache and the limiter **fail open** (served from Postgres, warning logged) and `/health` reports `degraded`.

### Caching (cache-aside)

| Cached                                       | Key                                       | Invalidated by                                                        |
| -------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------- |
| `GET /products/:id`                          | `product:<id>`                            | product update / delete, checkout and cancel (stock), category rename |
| `GET /products?...`                          | `products:v<N>:<hash of query>`           | any product write or stock change bumps `N`                           |
| `GET /categories/:id`, `GET /categories?...` | `category:<id>`, `categories:v<N>:<hash>` | category writes                                                       |

- TTL `CACHE_TTL_SECONDS` (60 to 300, default 120) plus up to 10 % random jitter so keys do not expire together.
- Lists are invalidated with a per-namespace **version key**: bumping it makes every old list key unreachable (they expire on their own). Renaming a category deletes product details by prefix with incremental `SCAN` + `UNLINK`, never `KEYS`.
- **Stampede protection**: on a miss only one caller takes a short `SET NX PX` lock and rebuilds; concurrent callers wait briefly for its result. The lock is released with a compare-and-delete script.
- Invalidation runs after the database commit, never inside a transaction. A read racing a write can at worst re-cache an old value until its TTL expires.

### Rate limiting

Sliding-window log in one atomic Lua script (sorted set per key, Redis clock). Rejected requests are not counted, so a blocked client recovers as the window slides.

| Scope                                     | Limit           | Key                        |
| ----------------------------------------- | --------------- | -------------------------- |
| Every route except `/health`, `/docs`     | 100 / min       | client IP                  |
| `POST /auth/login`, `POST /auth/register` | 5 / 15 min each | client IP + email (hashed) |
| `POST /auth/refresh`                      | 10 / min        | client IP                  |
| `POST /orders`                            | 10 / min        | user                       |

Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` (seconds until a slot frees up); over the limit the API answers `429 RATE_LIMITED` with `Retry-After`. The client IP comes from `req.ip`, so set `TRUST_PROXY` to match the deployment (`false` when exposed directly, `1` behind one reverse proxy); otherwise anyone could pick their own IP with `X-Forwarded-For`.

### Idempotent checkout

`POST /orders` accepts an optional `Idempotency-Key` header (8 to 128 characters of `A-Za-z0-9_-`), scoped to the user and kept for 24 h:

- First request: the key is claimed atomically (`SET NX`) as _pending_, the order is placed, and the response is stored.
- Retry with the same key and body: the stored order comes back with `201` and `Idempotent-Replayed: true`. No second order.
- Retry while the first is still running: `409 IDEMPOTENCY_IN_PROGRESS`. Same key with a different body: `422 IDEMPOTENCY_KEY_REUSED`.
- A failed attempt (empty cart, out of stock, ...) frees the key so it can be retried.
- If Redis is unavailable a request **with** a key gets `503` instead of risking a duplicate order.

## Concurrency: many users buying the last item

Checkout runs in one short transaction with no network calls inside it:

1. Lock the customer's cart row (`SELECT ... FOR UPDATE`) so a double submit of the same cart runs one after the other; the second finds the cart empty.
2. Read the cart lines **sorted by product id**, so every transaction takes product row locks in the same order and two multi-item checkouts cannot deadlock.
3. Per line, one atomic conditional update that also reads the price snapshot:
   `UPDATE products SET stock = stock - $qty WHERE id = $id AND stock >= $qty AND is_active AND deleted_at IS NULL RETURNING price`.
   If it changes 0 rows the whole transaction rolls back and the API returns `409 INSUFFICIENT_STOCK`.
4. Insert the order and its items, empty the cart, commit.

The database `CHECK (stock >= 0)` stays on as a last line of defence.

**Proof** (`npm run test:race`, run 5 times in a row, all green): 100 customers check out the last 10 units at the same time → exactly 10 orders, 90 × `409`, stock `0`, never negative. Also: 60 parallel two-item carts listed in opposite orders (no deadlock, no oversell), 5 parallel submits of one cart (1 order), and 10 parallel requests sharing an `Idempotency-Key` (1 order).

Alternatives considered:

| Approach                                                                     | Why not the primary choice                                                                                                                                                |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pessimistic `SELECT ... FOR UPDATE` on the product, then check and decrement | Correct, but two round trips per line while holding the lock; the conditional `UPDATE` takes the same row lock for one statement only.                                    |
| Optimistic `@VersionColumn` check with retry                                 | Under contention for a hot item most attempts conflict and retry, adding latency and load exactly when traffic peaks. The version column is still used for product edits. |
| Redis counter / Lua reservation in front of Postgres                         | Fast, but two sources of truth for stock that must be reconciled; unnecessary at this scale.                                                                              |

## Security decisions

| Area                 | Decision                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Passwords            | bcrypt cost 12; 8 to 72 bytes (longer inputs are rejected, not silently truncated).                                                                                                                                                                                                                                            |
| Tokens               | Separate secrets for access and refresh tokens. Access JWT (HS256, algorithm pinned) lives 15 min. The refresh token is an opaque random value in an `httpOnly`, `sameSite=strict` cookie scoped to `/auth` (`secure` in production); only its HMAC is stored. Rotation with reuse detection revokes the whole session family. |
| Login                | Same `401` for unknown email, wrong password and inactive account, with equalised timing; 5 attempts per 15 min per IP + email.                                                                                                                                                                                                |
| Privilege escalation | Public registration can never create an admin. Roles are changed only by admins, who cannot demote or deactivate themselves. Deactivation revokes all sessions.                                                                                                                                                                |
| Authorization        | Role checks in middleware (`403`); ownership checks in services (a seller edits only their products, a customer sees only their orders and addresses). Other customers' orders, cart lines and addresses return `404`, so their ids cannot be probed.                                                                          |
| Input                | Every body, query and path parameter is validated with zod; unknown fields are rejected. Prices, totals, user ids and roles are always derived on the server, never taken from the client. JSON bodies are capped at 10 kb.                                                                                                    |
| Database             | Parameterised queries only, `synchronize` off (migrations only), CHECK constraints (`stock >= 0`, `price >= 0`, ...) as a second line of defence.                                                                                                                                                                              |
| HTTP                 | `helmet` headers, CORS allowlist from env, `x-powered-by` off, rate limits with correct client IPs (`TRUST_PROXY`).                                                                                                                                                                                                            |
| Errors and logs      | Clients never see stack traces or SQL errors. pino redacts `authorization`, cookies, passwords and tokens.                                                                                                                                                                                                                     |
| Secrets              | Only from env, validated at boot; `.env` is git- and docker-ignored; `.env.example` lists every variable without values. CI uses throwaway service credentials.                                                                                                                                                                |
| Containers           | Multi-stage image without dev dependencies or sources, running as the non-root `node` user; Redis requires a password and is bound to localhost.                                                                                                                                                                               |
| Dependencies         | `npm audit --audit-level=high` runs in CI.                                                                                                                                                                                                                                                                                     |

## CI

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every push to `main` and every pull request, with Postgres 16 and Redis 7 as service containers: lint, typecheck, build, the test suite, the race-condition proof and `npm audit`. A second job builds the Docker image.

## Deploy to Vercel (free)

The API runs as one Vercel Function ([api/index.js](api/index.js) re-exports the `tsc`-compiled
[src/vercel.ts](src/vercel.ts), which opens the database pool and Redis once per instance).
[vercel.json](vercel.json) forces the "Other" preset (Vercel's Express preset would compile the
TypeScript itself, without decorator metadata) and rewrites every path to that function.
Postgres and Redis come from free hosted plans: **Neon** (Postgres) and **Upstash** (Redis).
Vercel's Hobby plan is free for personal, non-commercial projects.

The frontend reaches the API through its own `/api` rewrite, so the browser sees one origin: the
`SameSite=Strict` refresh cookie keeps working (cross-site cookies are blocked by Safari and
Brave), and no CORS is needed. That is why `REFRESH_COOKIE_PATH` is `/api/auth` there.

1. **Neon** (neon.tech, free plan): create a project. From _Connect_, note the host of the
   **pooled** connection (`...-pooler...neon.tech`), the **direct** host, the user, password and
   database (`neondb`).
2. **Upstash** (upstash.com, free plan): create a Redis database (TLS on). Note the endpoint, port
   `6379` and the password.
3. **Schema and seed**, from this folder on your machine, against the direct host (values set in
   the shell win over `.env`; pick new seed passwords, not the local ones):

   ```powershell
   $env:POSTGRES_HOST='<direct host>'; $env:POSTGRES_USER='<user>'; $env:POSTGRES_PASSWORD='<password>'; $env:POSTGRES_DB='neondb'; $env:POSTGRES_SSL='true'
   npm run migration:run
   $env:SEED_ADMIN_PASSWORD='<new>'; $env:SEED_SELLER_PASSWORD='<new>'; $env:SEED_CUSTOMER_PASSWORD='<new>'
   npm run seed
   ```

4. **Vercel**: _Add New → Project_, import this repository, name it (for example `bazario-api`;
   the URL becomes `https://bazario-api.vercel.app`). Leave the build settings: `vercel.json` sets
   them. Add these environment variables, then deploy:

   | Variable                                              | Value                                                      |
   | ----------------------------------------------------- | ---------------------------------------------------------- |
   | `NODE_ENV`                                            | `production`                                               |
   | `POSTGRES_HOST`                                       | Neon **pooled** host                                       |
   | `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | from Neon                                                  |
   | `POSTGRES_SSL` / `POSTGRES_POOL_MAX`                  | `true` / `3`                                               |
   | `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD`        | from Upstash (`6379`)                                      |
   | `REDIS_TLS`                                           | `true`                                                     |
   | `ACCESS_TOKEN_SECRET` / `REFRESH_TOKEN_SECRET`        | two **new** random values (see `.env.example`)             |
   | `REFRESH_COOKIE_PATH`                                 | `/api/auth`                                                |
   | `CORS_ORIGINS`                                        | the frontend URL, for example `https://bazario.vercel.app` |
   | `TRUST_PROXY`                                         | `true` (Vercel overwrites `X-Forwarded-For`)               |

5. Check `https://<api>.vercel.app/health` → `{"status":"ok", ...}` and `/docs`.

`npm run seed:demo` refuses `NODE_ENV=production`; for demo data on Neon run it locally with the
Neon variables above (it adds 1000 users, which fits Neon's free storage).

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
