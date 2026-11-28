import { z } from "zod";
import { objectIdSchema } from "./common.validators.js";

export const sourceModeSchema = z.enum(["hybrid", "web", "files"]);

export const createChatBodySchema = z.object({
  fileId: objectIdSchema.nullable().optional(),
  sourceMode: sourceModeSchema.optional(),
  title: z.string().trim().min(1).max(160).optional(),
});

export const listChatsQuerySchema = z.object({
  fileId: objectIdSchema.optional(),
  scope: z.enum(["all", "general", "file"]).optional(),
});

export const sendMessageBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Question is too short")
    .max(1000, "Question must be 1000 characters or fewer"),
  sourceMode: sourceModeSchema.optional(),
  fileId: objectIdSchema.nullable().optional(),
});
