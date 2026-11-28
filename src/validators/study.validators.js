import { z } from "zod";
import { objectIdSchema } from "./common.validators.js";

export const patchCardBodySchema = z.object({
  learned: z.boolean(),
});

export const generateQuizBodySchema = z.object({
  count: z.coerce.number().int().min(1).max(10).default(5),
});

export const feedbackBodySchema = z.object({
  fileId: objectIdSchema,
  helpful: z.boolean(),
});
