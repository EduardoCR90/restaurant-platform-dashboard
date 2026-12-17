import { z } from 'zod';
import { roles } from './access.ts';
const historicalAssignment = z.object({ restaurant_id: z.uuid(), role: z.enum(roles) }).strict();
const assignment = historicalAssignment.extend({ role: z.literal('restaurant_owner') });
export const directoryRequest = z.discriminatedUnion('operation', [
  z
    .object({
      operation: z.literal('directory_list'),
      payload: z
        .object({ search: z.string().trim().max(254), page: z.number().int().min(0).max(10000) })
        .strict(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('directory_invite'),
      payload: z
        .object({
          email: z.email().max(254),
          restaurants: z
            .array(assignment)
            .min(1)
            .max(20)
            .refine((a) => new Set(a.map((x) => x.restaurant_id)).size === a.length),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      operation: z.enum(['directory_resend', 'directory_cancel']),
      payload: z.object({ id: z.uuid() }).strict(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('directory_access'),
      payload: assignment
        .extend({ user_id: z.uuid(), mode: z.enum(['assign', 'revoke']) })
        .strict(),
    })
    .strict(),
]);
export const directoryResult = z.object({
  users: z.array(
    z.object({
      id: z.uuid(),
      email: z.string(),
      display_name: z.string(),
      status: z.string(),
      confirmed: z.boolean(),
      memberships: z.array(historicalAssignment.extend({ name: z.string(), status: z.string() })),
    }),
  ),
  invitations: z.array(
    z.object({
      id: z.uuid(),
      email: z.string(),
      name: z.string(),
      role: z.enum(roles),
      status: z.enum(['pending', 'sent', 'failed', 'cancelled']),
      updated_at: z.string(),
      confirmed: z.boolean(),
    }),
  ),
});
export type DirectoryResult = z.infer<typeof directoryResult>;
