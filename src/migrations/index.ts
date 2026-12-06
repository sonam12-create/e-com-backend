import { InitialSchema1796574982433 } from './1796574982433-InitialSchema.js';
import { AddOrderShippingAddress1796577964420 } from './1796577964420-AddOrderShippingAddress.js';

/**
 * Explicit, ordered list of migrations (no globs): loads reliably under tsx, compiled JS and
 * Jest ESM. After `npm run migration:generate`, add the new class here.
 */
export const migrations = [InitialSchema1796574982433, AddOrderShippingAddress1796577964420];
