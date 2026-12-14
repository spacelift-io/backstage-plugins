import { z } from 'zod';

export const StackSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional().nullable(),
  labels: z.array(z.string()),
  state: z.enum([
    'APPLYING',
    'CONFIRMED',
    'DESTROYING',
    'DISCARDED',
    'FAILED',
    'FINISHED',
    'INITIALIZING',
    'NONE',
    'PLANNING',
    'PREPARING',
    'PREPARING_APPLY',
    'PREPARING_REPLAN',
    'QUEUED',
    'READY',
    'REPLAN_REQUESTED',
    'STOPPED',
    'UNCONFIRMED',
  ]),
  branch: z.string(),
  canWrite: z.boolean().optional(),
  spaceDetails: z.object({
    id: z.string(),
    name: z.string(),
  }),
});
export const StacksSchema = z.array(StackSchema);
export type Stack = z.infer<typeof StackSchema>;

export const TriggerRunResponseSchema = z.object({
  id: z.string(),
  state: z.string(),
});
export type TriggerRunResponse = z.infer<typeof TriggerRunResponseSchema>;

export const SpaceliftViewerSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  admin: z.boolean(),
  teams: z.array(z.string()),
  identityProvider: z.string(),
  avatarURL: z.string(),
  validUntil: z.number(),
});
export type SpaceliftViewer = z.infer<typeof SpaceliftViewerSchema>;
