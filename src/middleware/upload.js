import multer from "multer";
import { AppError } from "../utils/AppError.js";

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: 1,
  },
});

// Rule #13: Enforce strict 20 MB upload limit before magic-byte verification
function makeSingleUpload(fieldName) {
  return function handleUpload(req, res, next) {
    uploader.single(fieldName)(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return next(new AppError("File exceeds maximum allowed size of 20 MB.", 400, "FILE_TOO_LARGE"));
        }
        return next(new AppError(`Upload error: ${err.message}`, 400, "UPLOAD_ERROR"));
      }
      return next(err);
    });
  };
}

export const singleStudyUpload = makeSingleUpload("file");
export const singleAudioUpload = makeSingleUpload("audio");
