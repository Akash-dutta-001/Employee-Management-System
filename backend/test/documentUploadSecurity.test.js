const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  fileFilter,
  hasValidSignature,
  ALLOWED_FILE_TYPES,
  MAX_FILE_SIZE,
} = require("../middleware/documentUploadMiddleware");

function runFileFilter(file) {
  return new Promise((resolve, reject) => {
    fileFilter({}, file, (error, accepted) => {
      if (error) return reject(error);
      resolve(accepted);
    });
  });
}

function withTempFile(t, bytes) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "employee-upload-test-"));
  const filePath = path.join(directory, "upload.bin");
  fs.writeFileSync(filePath, bytes);
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return filePath;
}

test("upload allowlist contains only the supported document extensions", () => {
  assert.deepEqual(Object.keys(ALLOWED_FILE_TYPES).sort(), [
    ".doc", ".docx", ".jpeg", ".jpg", ".pdf", ".png",
  ]);
});

test("upload size limit is 10 MiB", () => {
  assert.equal(MAX_FILE_SIZE, 10 * 1024 * 1024);
});

test("file filter accepts a PDF with its matching MIME type", async () => {
  assert.equal(await runFileFilter({
    originalname: "resume.pdf",
    mimetype: "application/pdf",
  }), true);
});

test("file filter accepts supported image and Word MIME types", async () => {
  for (const [extension, mimeTypes] of Object.entries(ALLOWED_FILE_TYPES)) {
    for (const mimetype of mimeTypes) {
      assert.equal(await runFileFilter({
        originalname: "document" + extension,
        mimetype,
      }), true, extension + " should accept " + mimetype);
    }
  }
});

test("file filter rejects an unsupported extension", async () => {
  await assert.rejects(
    runFileFilter({ originalname: "payload.exe", mimetype: "application/pdf" }),
    /Only PDF, JPG, PNG, DOC and DOCX files are allowed/
  );
});

test("file filter rejects a MIME type that does not match the extension", async () => {
  await assert.rejects(
    runFileFilter({ originalname: "payload.pdf", mimetype: "image/png" }),
    /Only PDF, JPG, PNG, DOC and DOCX files are allowed/
  );
});

test("PDF signature accepts the PDF magic header", (t) => {
  const filePath = withTempFile(t, Buffer.from("%PDF-1.7\nbody"));
  assert.equal(hasValidSignature(filePath, ".pdf"), true);
});

test("PNG signature accepts the complete PNG header", (t) => {
  const filePath = withTempFile(t, Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
  ]));
  assert.equal(hasValidSignature(filePath, ".png"), true);
});

test("JPEG signature accepts the JPEG start marker", (t) => {
  const filePath = withTempFile(t, Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  ]));
  assert.equal(hasValidSignature(filePath, ".jpg"), true);
  assert.equal(hasValidSignature(filePath, ".jpeg"), true);
});

test("DOCX signature accepts a ZIP container header", (t) => {
  const filePath = withTempFile(t, Buffer.from([
    0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00,
  ]));
  assert.equal(hasValidSignature(filePath, ".docx"), true);
});

test("legacy DOC signature accepts the OLE compound-file header", (t) => {
  const filePath = withTempFile(t, Buffer.from([
    0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
  ]));
  assert.equal(hasValidSignature(filePath, ".doc"), true);
});

test("signature validation rejects content that does not match the extension", (t) => {
  const filePath = withTempFile(t, Buffer.from("not a real PDF"));
  assert.equal(hasValidSignature(filePath, ".pdf"), false);
  assert.equal(hasValidSignature(filePath, ".exe"), false);
});
