const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const User = require("../models/User");

const {
  getEmployees,
  getEmployee,
  createEmployee,
  updateEmployee,
  updateEmployeeStatus,
  deleteEmployee,

  // Attendance
  getAttendance,
  createAttendance,
  updateAttendance,
  deleteAttendance,

  // Performance
  getPerformanceReviews,
  createPerformanceReview,
  updatePerformanceReview,
  deletePerformanceReview,

  // Documents
  getDocuments,
  createDocument,
  updateDocument,
  deleteDocument,
  downloadDocument,
} = require("../controllers/employeeController");

const authMiddleware = require("../middleware/authMiddleware");

const {
  authorize,
} = require("../middleware/roleMiddleware");

const employeeAccessMiddleware = require(
  "../middleware/employeeAccessMiddleware"
);

const router = express.Router();

/* =========================================================
   DOCUMENT UPLOAD CONFIGURATION
========================================================= */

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


/* =========================================================
   PROTECT ADMIN ACCOUNT STATUS
========================================================= */

const protectAdminStatusChange = async (req, res, next) => {
  try {
    // Only check when somebody is trying to deactivate
    // an employee.
    if (req.body?.status !== "Inactive") {
      return next();
    }

    // Only Admin accounts need this special protection.
    if (req.user?.role !== "Admin") {
      return next();
    }

    // Get the CURRENT logged-in User from MongoDB.
    const currentUser = await User.findById(req.user.id);

    if (!currentUser) {
      return res.status(401).json({
        message: "Current user account not found",
      });
    }

    // The logged-in user must actually be an Admin.
    if (currentUser.role !== "Admin") {
      return next();
    }

    // =====================================================
    // BLOCK ADMIN FROM DEACTIVATING THEIR OWN PROFILE
    // =====================================================

    if (
      currentUser.employee &&
      String(currentUser.employee) ===
        String(req.params.id)
    ) {
      return res.status(403).json({
        message:
          "You cannot deactivate your own Admin account",
      });
    }

    // Extra safety check using req.user.employeeId
    if (
      req.user.employeeId &&
      String(req.user.employeeId) ===
        String(req.params.id)
    ) {
      return res.status(403).json({
        message:
          "You cannot deactivate your own Admin account",
      });
    }

    next();
  } catch (error) {
    console.error(
      "Admin status protection error:",
      error
    );

    return res.status(500).json({
      message:
        "Failed to validate Admin account status change",
    });
  }
};

/* =========================================================
   EMPLOYEE ROUTES
========================================================= */


/* =========================================================
   GET ALL EMPLOYEES
========================================================= */

// Admin → all employees
// HR → all employees
// Employee → own employee profile only

router.get(
  "/",
  authMiddleware,

  (req, res, next) => {
    console.log(
      "GET /api/employees",
      "Role:",
      req.user?.role,
      "Employee ID:",
      req.user?.employeeId
    );

    // -------------------------------------------------------
    // EMPLOYEE
    // -------------------------------------------------------
    if (req.user.role === "Employee") {
      if (!req.user.employeeId) {
        return res.status(403).json({
          message:
            "Your account is not linked to an employee profile",
        });
      }

      // Continue to getEmployees()
      return next();
    }

    // -------------------------------------------------------
    // ADMIN / HR
    // -------------------------------------------------------
    if (
      req.user.role === "Admin" ||
      req.user.role === "HR"
    ) {
      // Check permission, then continue to getEmployees()
      return authorize(
        "employees",
        "view"
      )(req, res, next);
    }

    // -------------------------------------------------------
    // INVALID ROLE
    // -------------------------------------------------------
    return res.status(403).json({
      message: "Invalid user role",
    });
  },

  // IMPORTANT:
  // The actual controller is now a separate handler.
  getEmployees
);

/*
=========================================================
ADD EMPLOYEE
=========================================================

Admin + HR
*/

router.post(
  "/",
  authMiddleware,
  authorize("employees", "add"),
  createEmployee
);

/* =========================================================
   UPDATE EMPLOYEE ACCOUNT STATUS
========================================================= */

router.patch(
  "/:id/status",
  authMiddleware,
  updateEmployeeStatus
);

/*
=========================================================
UPDATE EMPLOYEE
=========================================================

Admin + HR
*/

router.put(
  "/:id",
  authMiddleware,
  authorize("employees", "edit"),
  updateEmployee
);

/*
=========================================================
DELETE EMPLOYEE
=========================================================

Admin only
*/

router.delete(
  "/:id",
  authMiddleware,
  authorize("employees", "delete"),
  deleteEmployee
);

/*
=========================================================
VIEW INDIVIDUAL EMPLOYEE
=========================================================

Admin → Any employee
HR → Any employee
Employee → Own employee only
*/

router.get(
  "/:id",
  authMiddleware,
  employeeAccessMiddleware,
  getEmployee
);

/* =========================================================
   ATTENDANCE ROUTES
========================================================= */

/*
GET ATTENDANCE
*/

router.get(
  "/:employeeId/attendance",
  authMiddleware,
  employeeAccessMiddleware,
  (req, res, next) => {

    if (
      req.user.role === "Admin" ||
      req.user.role === "HR"
    ) {
      return authorize(
        "attendance",
        "view"
      )(
        req,
        res,
        next
      );
    }

    next();
  },
  getAttendance
);

/*
ADD ATTENDANCE
*/

router.post(
  "/:employeeId/attendance",
  authMiddleware,
  authorize("attendance", "add"),
  createAttendance
);

/*
UPDATE ATTENDANCE
*/

router.put(
  "/:employeeId/attendance/:attendanceId",
  authMiddleware,
  authorize("attendance", "edit"),
  updateAttendance
);

/*
DELETE ATTENDANCE
*/

router.delete(
  "/:employeeId/attendance/:attendanceId",
  authMiddleware,
  authorize("attendance", "delete"),
  deleteAttendance
);

/* =========================================================
   PERFORMANCE ROUTES
========================================================= */

/*
GET PERFORMANCE
*/

router.get(
  "/:employeeId/performance",
  authMiddleware,
  employeeAccessMiddleware,
  (req, res, next) => {

    if (
      req.user.role === "Admin" ||
      req.user.role === "HR"
    ) {
      return authorize(
        "performance",
        "view"
      )(
        req,
        res,
        next
      );
    }

    next();
  },
  getPerformanceReviews
);

/*
ADD PERFORMANCE REVIEW
*/

router.post(
  "/:employeeId/performance",
  authMiddleware,
  authorize("performance", "add"),
  createPerformanceReview
);

/*
UPDATE PERFORMANCE REVIEW
*/

router.put(
  "/:employeeId/performance/:reviewId",
  authMiddleware,
  authorize("performance", "edit"),
  updatePerformanceReview
);

/*
DELETE PERFORMANCE REVIEW
*/

router.delete(
  "/:employeeId/performance/:reviewId",
  authMiddleware,
  authorize("performance", "delete"),
  deletePerformanceReview
);

/* =========================================================
   DOCUMENT ROUTES
========================================================= */

/*
GET DOCUMENTS
*/

router.get(
  "/:employeeId/documents",
  authMiddleware,
  employeeAccessMiddleware,
  (req, res, next) => {

    if (
      req.user.role === "Admin" ||
      req.user.role === "HR"
    ) {
      return authorize(
        "documents",
        "view"
      )(
        req,
        res,
        next
      );
    }

    next();
  },
  getDocuments
);

/*
VIEW / DOWNLOAD ONE DOCUMENT FILE
Login required. Admin/HR need documents:view, employees can only
open their own files (employeeAccessMiddleware).
Add ?download=1 to force a download instead of inline viewing.
*/

router.get(
  "/:employeeId/documents/:documentId/file",
  authMiddleware,
  employeeAccessMiddleware,
  (req, res, next) => {
    if (
      req.user.role === "Admin" ||
      req.user.role === "HR"
    ) {
      return authorize("documents", "view")(req, res, next);
    }

    next();
  },
  downloadDocument
);

/*
ADD DOCUMENT
*/

router.post(
  "/:employeeId/documents",
  authMiddleware,
  employeeAccessMiddleware,
  (req, res, next) => {
    // Employees can upload only to their own profile.
    // Admin/HR must have the normal employee-add permission.
    if (req.user?.role === "Employee") {
      return next();
    }

    return authorize("documents", "add")(req, res, next);
  },
  handleUpload,
  createDocument
);

/*
UPDATE DOCUMENT
*/

router.put(
  "/:employeeId/documents/:documentId",
  authMiddleware,
  employeeAccessMiddleware,
  (req, res, next) => {
    if (req.user?.role === "Employee") {
      return next();
    }

    return authorize("documents", "edit")(req, res, next);
  },
  handleUpload,
  updateDocument
);

/*
DELETE DOCUMENT
*/

router.delete(
  "/:employeeId/documents/:documentId",
  authMiddleware,
  employeeAccessMiddleware,
  (req, res, next) => {
    if (req.user?.role === "Employee") {
      return next();
    }

    return authorize("documents", "delete")(req, res, next);
  },
  deleteDocument
);

/* =========================================================
   EXPORT ROUTER
========================================================= */

module.exports = router;