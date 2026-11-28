import { z } from "zod";
import { objectIdSchema } from "./common.validators.js";

export const startStudyBodySchema = z
  .object({
    mode: z.enum(["beginning", "topic"]),
    topicId: objectIdSchema.optional(),
  })
  .refine((data) => data.mode !== "topic" || Boolean(data.topicId), {
    message: "topicId is required when mode is 'topic'",
    path: ["topicId"],
  });

export const questionBankBodySchema = z.object({
  supportFileIds: z.array(objectIdSchema).max(10).default([]),
  maxQuestions: z.coerce.number().int().min(1).max(20).default(10),
});

export const evaluateFileBodySchema = z.object({
  cases: z
    .array(
      z.object({
        question: z.string().trim().min(2).max(500),
        expectedPage: z.coerce.number().int().min(1).max(5000).optional(),
        shouldMatch: z.boolean().default(true),
      })
    )
    .min(1)
    .max(30),
});
