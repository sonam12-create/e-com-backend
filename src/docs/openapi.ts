import { z, type ZodType } from 'zod';
import { loginSchema, registerSchema } from '../modules/auth/auth.schema.js';
import {
  listUsersQuery,
  setRolesBody,
  setStatusBody,
  updateUserBody,
} from '../modules/users/users.schema.js';
import { createAddressBody, updateAddressBody } from '../modules/addresses/addresses.schema.js';
import {
  createCategoryBody,
  listCategoriesQuery,
  updateCategoryBody,
} from '../modules/categories/categories.schema.js';
import {
  createProductBody,
  listProductsQuery,
  updateProductBody,
} from '../modules/products/products.schema.js';
import { addCartItemBody, updateCartItemBody } from '../modules/cart/cart.schema.js';
import {
  createOrderBody,
  IDEMPOTENCY_HEADER,
  idempotencyKey,
  listOrdersQuery,
  updateOrderStatusBody,
} from '../modules/orders/orders.schema.js';

/**
 * OpenAPI 3.1 document. Request schemas are generated from the same zod schemas that
 * validate requests, so the docs cannot drift from the real validation rules.
 */

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Access = 'public' | 'bearer' | 'cookie' | 'optional';

interface Operation {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  access: Access;
  body?: ZodType;
  query?: ZodType;
  /** Optional request headers. */
  headers?: { name: string; schema: ZodType; description: string }[];
  status?: number;
}

const jsonSchema = (schema: ZodType) =>
  z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any', target: 'draft-2020-12' });

function queryParams(schema: ZodType) {
  const { properties = {}, required = [] } = jsonSchema(schema) as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  return Object.entries(properties).map(([name, s]) => ({
    name,
    in: 'query',
    required: required.includes(name),
    schema: s,
  }));
}

const ops: Operation[] = [
  {
    method: 'get',
    path: '/health',
    tag: 'Health',
    summary: 'Liveness and database check',
    access: 'public',
  },

  {
    method: 'post',
    path: '/auth/register',
    tag: 'Auth',
    summary: 'Register as customer or seller',
    access: 'public',
    body: registerSchema,
    status: 201,
  },
  {
    method: 'post',
    path: '/auth/login',
    tag: 'Auth',
    summary: 'Log in; sets the refresh cookie',
    access: 'public',
    body: loginSchema,
  },
  {
    method: 'post',
    path: '/auth/refresh',
    tag: 'Auth',
    summary: 'Rotate the refresh token, get a new access token',
    access: 'cookie',
  },
  {
    method: 'post',
    path: '/auth/logout',
    tag: 'Auth',
    summary: 'Revoke the refresh token',
    access: 'cookie',
    status: 204,
  },
  { method: 'get', path: '/auth/me', tag: 'Auth', summary: 'Current user', access: 'bearer' },

  {
    method: 'get',
    path: '/users',
    tag: 'Users',
    summary: 'List users (admin)',
    access: 'bearer',
    query: listUsersQuery,
  },
  {
    method: 'get',
    path: '/users/{id}',
    tag: 'Users',
    summary: 'Get a user (self or admin)',
    access: 'bearer',
  },
  {
    method: 'patch',
    path: '/users/{id}',
    tag: 'Users',
    summary: 'Update a user (self or admin)',
    access: 'bearer',
    body: updateUserBody,
  },
  {
    method: 'put',
    path: '/users/{id}/roles',
    tag: 'Users',
    summary: "Replace a user's roles (admin)",
    access: 'bearer',
    body: setRolesBody,
  },
  {
    method: 'patch',
    path: '/users/{id}/status',
    tag: 'Users',
    summary: 'Activate or deactivate a user (admin)',
    access: 'bearer',
    body: setStatusBody,
  },

  {
    method: 'get',
    path: '/users/me/addresses',
    tag: 'Addresses',
    summary: 'List my addresses',
    access: 'bearer',
  },
  {
    method: 'post',
    path: '/users/me/addresses',
    tag: 'Addresses',
    summary: 'Add an address',
    access: 'bearer',
    body: createAddressBody,
    status: 201,
  },
  {
    method: 'patch',
    path: '/users/me/addresses/{id}',
    tag: 'Addresses',
    summary: 'Update an address',
    access: 'bearer',
    body: updateAddressBody,
  },
  {
    method: 'post',
    path: '/users/me/addresses/{id}/default',
    tag: 'Addresses',
    summary: 'Make an address the default',
    access: 'bearer',
  },
  {
    method: 'delete',
    path: '/users/me/addresses/{id}',
    tag: 'Addresses',
    summary: 'Delete an address',
    access: 'bearer',
    status: 204,
  },

  {
    method: 'get',
    path: '/categories',
    tag: 'Categories',
    summary: 'List categories',
    access: 'public',
    query: listCategoriesQuery,
  },
  {
    method: 'get',
    path: '/categories/{id}',
    tag: 'Categories',
    summary: 'Get a category',
    access: 'public',
  },
  {
    method: 'post',
    path: '/categories',
    tag: 'Categories',
    summary: 'Create a category (admin)',
    access: 'bearer',
    body: createCategoryBody,
    status: 201,
  },
  {
    method: 'patch',
    path: '/categories/{id}',
    tag: 'Categories',
    summary: 'Update a category (admin)',
    access: 'bearer',
    body: updateCategoryBody,
  },
  {
    method: 'delete',
    path: '/categories/{id}',
    tag: 'Categories',
    summary: 'Delete an empty category (admin)',
    access: 'bearer',
    status: 204,
  },

  {
    method: 'get',
    path: '/products',
    tag: 'Products',
    summary: 'Browse active products (filter, search, sort)',
    access: 'public',
    query: listProductsQuery,
  },
  {
    method: 'get',
    path: '/products/{id}',
    tag: 'Products',
    summary: 'Get a product (inactive: owner or admin only)',
    access: 'optional',
  },
  {
    method: 'post',
    path: '/products',
    tag: 'Products',
    summary: 'Create a product (seller)',
    access: 'bearer',
    body: createProductBody,
    status: 201,
  },
  {
    method: 'patch',
    path: '/products/{id}',
    tag: 'Products',
    summary: 'Update a product (owner seller or admin)',
    access: 'bearer',
    body: updateProductBody,
  },
  {
    method: 'delete',
    path: '/products/{id}',
    tag: 'Products',
    summary: 'Soft-delete a product (owner seller or admin)',
    access: 'bearer',
    status: 204,
  },

  { method: 'get', path: '/cart', tag: 'Cart', summary: 'My cart (customer)', access: 'bearer' },
  {
    method: 'delete',
    path: '/cart',
    tag: 'Cart',
    summary: 'Empty my cart',
    access: 'bearer',
    status: 204,
  },
  {
    method: 'post',
    path: '/cart/items',
    tag: 'Cart',
    summary: 'Add a product (or increase its quantity)',
    access: 'bearer',
    body: addCartItemBody,
    status: 201,
  },
  {
    method: 'patch',
    path: '/cart/items/{id}',
    tag: 'Cart',
    summary: 'Set the quantity of a cart line',
    access: 'bearer',
    body: updateCartItemBody,
  },
  {
    method: 'delete',
    path: '/cart/items/{id}',
    tag: 'Cart',
    summary: 'Remove a cart line',
    access: 'bearer',
    status: 204,
  },

  {
    method: 'post',
    path: '/orders',
    tag: 'Orders',
    summary: 'Checkout the cart (customer)',
    access: 'bearer',
    body: createOrderBody,
    headers: [
      {
        name: IDEMPOTENCY_HEADER,
        schema: idempotencyKey,
        description:
          'Optional. A retry with the same key and body returns the original order (header Idempotent-Replayed: true) for 24 h instead of placing another.',
      },
    ],
    status: 201,
  },
  {
    method: 'get',
    path: '/orders',
    tag: 'Orders',
    summary: 'My orders (admin: all orders)',
    access: 'bearer',
    query: listOrdersQuery,
  },
  {
    method: 'get',
    path: '/orders/selling',
    tag: 'Orders',
    summary: 'Orders containing my products, newest first (seller fulfilment queue)',
    access: 'bearer',
    query: listOrdersQuery,
  },
  {
    method: 'get',
    path: '/orders/{id}',
    tag: 'Orders',
    summary: 'Get an order (customer, seller of an item, or admin)',
    access: 'bearer',
  },
  {
    method: 'patch',
    path: '/orders/{id}/status',
    tag: 'Orders',
    summary: 'Advance status: pending→paid→shipped→delivered (seller or admin)',
    access: 'bearer',
    body: updateOrderStatusBody,
  },
  {
    method: 'post',
    path: '/orders/{id}/cancel',
    tag: 'Orders',
    summary: 'Cancel a pending or paid order and restock (customer or admin)',
    access: 'bearer',
  },
];

const errorResponse = { $ref: '#/components/responses/Error' };

function buildOperation(op: Operation) {
  const status = String(op.status ?? 200);
  const parameters = [
    ...(op.path.includes('{id}')
      ? [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }]
      : []),
    ...(op.query ? queryParams(op.query) : []),
    ...(op.headers ?? []).map((h) => ({
      name: h.name,
      in: 'header',
      required: false,
      description: h.description,
      schema: jsonSchema(h.schema),
    })),
  ];
  return {
    tags: [op.tag],
    summary: op.summary,
    ...(op.access === 'bearer' && { security: [{ bearerAuth: [] }] }),
    ...(op.access === 'optional' && { security: [{}, { bearerAuth: [] }] }),
    ...(op.access === 'cookie' && { security: [{ refreshCookie: [] }] }),
    ...(parameters.length && { parameters }),
    ...(op.body && {
      requestBody: {
        required: true,
        content: { 'application/json': { schema: jsonSchema(op.body) } },
      },
    }),
    responses: {
      [status]: { description: status === '204' ? 'No content' : 'Success' },
      '400': errorResponse,
      ...(op.access !== 'public' && { '401': errorResponse, '403': errorResponse }),
      ...(op.path.includes('{id}') && { '404': errorResponse }),
      ...(op.path !== '/health' && {
        '429': { $ref: '#/components/responses/RateLimited' },
      }),
    },
  };
}

export function buildOpenApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of ops) {
    (paths[op.path] ??= {})[op.method] = buildOperation(op);
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'E-commerce API',
      version: '1.0.0',
      description:
        'List endpoints return `{ data, meta: { page, limit, total } }` (limit ≤ 50). Money values are decimal strings such as "19.99". Errors are `{ error: { code, message, details? } }`.',
    },
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        refreshCookie: { type: 'apiKey', in: 'cookie', name: 'refresh_token' },
      },
      responses: {
        RateLimited: {
          description:
            'Too many requests. Retry after the Retry-After seconds. Limited responses also carry X-RateLimit-Limit, X-RateLimit-Remaining and X-RateLimit-Reset.',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorBody' } },
          },
        },
        Error: {
          description: 'Error',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorBody' } },
          },
        },
      },
      schemas: {
        ErrorBody: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { path: { type: 'string' }, message: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}
