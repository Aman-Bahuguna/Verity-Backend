import { z } from "zod";

export const updateUserBodySchema = z
  .object({
    role: z.enum(["learner", "admin"]).optional(),
    isActive: z.boolean().optional(),
    dailyQueryLimit: z.number().int().min(1).max(5000).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Provide at least one field to update",
  });
