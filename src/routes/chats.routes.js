import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rateLimit.js";
import { singleAudioUpload } from "../middleware/upload.js";
import { validate } from "../middleware/validate.js";
import { idParamSchema } from "../validators/common.validators.js";
import {
  createChatBodySchema,
  listChatsQuerySchema,
  sendMessageBodySchema,
} from "../validators/chat.validators.js";
import {
  createChat,
  deleteChat,
  getChatById,
  listChats,
  sendMessage,
  transcribeAudio,
} from "../controllers/chats.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", validate({ query: listChatsQuerySchema }), listChats);
router.post("/", validate({ body: createChatBodySchema }), createChat);
router.post("/transcribe", aiLimiter, singleAudioUpload, transcribeAudio);
router.get("/:id", validate({ params: idParamSchema }), getChatById);
router.delete("/:id", validate({ params: idParamSchema }), deleteChat);
router.post(
  "/:id/messages",
  aiLimiter,
  validate({ params: idParamSchema, body: sendMessageBodySchema }),
  sendMessage
);

export default router;
