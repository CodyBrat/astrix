import { z } from 'zod';
import { badRequest } from './errors.js';

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) throw badRequest('Validation failed', z.flattenError(result.error));
  return result.data;
}

export const uuid = z.uuid();
