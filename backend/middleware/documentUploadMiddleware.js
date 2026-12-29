const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const uploadDirectory = path.join(
  __dirname,
  "../uploads/documents"
);

if (!fs.existsSync(uploadDirectory)) {
  fs.mkdirSync(uploadDirectory, {
    recursive: true,
  });
}

// Allowed types: the extension AND the mimetype must agree, and the
// real file content is checked again (magic bytes) after upload.
const ALLOWED_FILE_TYPES = {
  ".pdf": ["application/pdf"],
  ".jpg": ["image/jpeg", "image/jpg"],
  ".jpeg": ["image/jpeg", "image/jpg"],
  ".png": ["image/png"],
  ".doc": ["application/msword"],
  ".docx": [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDirectory);
  },

  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();

    const uniqueName =
      Date.now() +
      "-" +
      crypto.randomBytes(8).toString("hex") +
      extension;

    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,

  limits: {
    fileSize: 10 * 1024 * 1024,
  },

  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowedMimeTypes = ALLOWED_FILE_TYPES[extension];

    if (allowedMimeTypes && allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          "Only PDF, JPG, PNG, DOC and DOCX files are allowed"
        )
      );
    }
  },
});

// Check the real file signature, not just what the browser claimed.
const hasValidSignature = (filePath, extension) => {
  const fd = fs.openSync(filePath, "r");
  const header = Buffer.alloc(8);

  try {
    fs.readSync(fd, header, 0, 8, 0);
  } finally {
    fs.closeSync(fd);
  }

  switch (extension) {
    case ".pdf":
      return header.subarray(0, 5).toString("latin1") === "%PDF-";
    case ".png":
      return header.equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      );
    case ".jpg":
    case ".jpeg":
      return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    case ".docx":
      return header[0] === 0x50 && header[1] === 0x4b; // ZIP container "PK"
    case ".doc":
      return header[0] === 0xd0 && header[1] === 0xcf && header[2] === 0x11 && header[3] === 0xe0;
    default:
      return false;
  }
};

const validateUploadedFile = (req, res, next) => {
  if (!req.file) return next();

  const extension = path.extname(req.file.filename).toLowerCase();

  let valid = false;

  try {
    valid = hasValidSignature(req.file.path, extension);
  } catch (error) {
    valid = false;
  }

  if (!valid) {
    fs.unlink(req.file.path, () => {});

    return res.status(400).json({
      message: "The uploaded file content does not match its file type",
    });
  }

  next();
};

// Turn multer errors (wrong type, too large) into clean 400 responses.
const handleUpload = (req, res, next) => {
  upload.single("documentFile")(req, res, (error) => {
    if (error) {
      return res.status(400).json({
        message:
          error.code === "LIMIT_FILE_SIZE"
            ? "File is too large (max 10 MB)"
            : error.message,
      });
    }

    validateUploadedFile(req, res, next);
  });
};


module.exports = {
  handleUpload,
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowedMimeTypes = ALLOWED_FILE_TYPES[extension];

    if (allowedMimeTypes && allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF, JPG, PNG, DOC and DOCX files are allowed"));
    }
  },
  hasValidSignature,
  ALLOWED_FILE_TYPES,
  MAX_FILE_SIZE: 10 * 1024 * 1024,
};
