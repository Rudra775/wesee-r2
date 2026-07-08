import { z } from "zod";

export const updateDraftSchema = z.object({
  title: z.string().min(1).max(200),

  body: z.string().min(1),

  type: z.string(),

  status: z.string(),

  tags: z.string(),

  // version is the concurrency token. The client sends the version it loaded.
  // The backend only applies the update if the stored version still matches,
  // making concurrent overwrites impossible without explicit conflict resolution.
  version: z.number().int().positive(),
});

export type UpdateDraftInput = z.infer<typeof updateDraftSchema>;