import { z } from 'zod';
import {
  businessParams,
  idSchema,
  reportDates,
  validDates,
} from '../operations/operations.schemas.js';
import { CANCELLED_BY_FILTERS } from './records.repository.js';
import { EXPORT_KINDS } from './records.service.js';

export { businessParams };

const paging = {
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
};
const search = z.string().trim().max(160).optional();

export const accountsQuery = z.strictObject({ ...paging, search });
export const cancellationsQuery = z.strictObject({
  ...paging,
  search,
  by: z.enum(CANCELLED_BY_FILTERS).optional(),
});
export const periodQuery = z
  .strictObject({ ...paging, ...reportDates })
  .refine(validDates, 'Select up to 366 days.');
export const exportParams = z.strictObject({ businessId: idSchema, kind: z.enum(EXPORT_KINDS) });
export const exportBody = z.strictObject(reportDates).refine(validDates, 'Select up to 366 days.');
