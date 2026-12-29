import { z } from 'zod';

const ID = z.string().regex(/^[1-9]\d{0,19}$/, 'Invalid ID.');
export const businessParams = z.strictObject({ businessId: ID });
export const channelParams = z.strictObject({ businessId: ID, channelId: ID });
export const conversationParams = z.strictObject({ businessId: ID, conversationId: ID });
export const listQuery = z.strictObject({
  status: z.enum(['all', 'unread', 'open', 'pending', 'resolved']).optional(),
  search: z.string().trim().max(120).optional(),
});
export const sendMessageBody = z.strictObject({
  text: z.string().trim().min(1).max(2000),
  clientRequestId: z.string().uuid(),
});
export const statusBody = z.strictObject({
  status: z.enum(['open', 'pending', 'resolved']),
});
export const scanModeBody = z.strictObject({
  scanMode: z.enum(['auto', 'manual']),
});
