import { z } from 'zod';

export const idParam = z.object({ id: z.uuid() });
export type IdParam = z.infer<typeof idParam>;

/** Rejects an empty PATCH body (`{}`), which would otherwise be a silent no-op. */
export const nonEmpty = <T extends Record<string, unknown>>(value: T) =>
  Object.values(value).some((v) => v !== undefined);
export const NON_EMPTY_MESSAGE = 'Provide at least one field to update';
