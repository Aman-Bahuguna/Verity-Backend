import { z } from "zod";

export const patchCardBodySchema = z.object({
  learned: z.boolean(),
});
