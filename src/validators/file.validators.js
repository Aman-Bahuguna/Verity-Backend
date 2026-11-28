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
