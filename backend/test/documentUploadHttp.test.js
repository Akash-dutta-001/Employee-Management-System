const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const express = require("express");
const jwt = require("jsonwebtoken");

const User = require("../models/User");
const Employee = require("../models/Employee");
const employeeRoutes = require("../routes/employeeRoutes");

const JWT_SECRET = "document-upload-http-test-secret";
const EMPLOYEE_ID = "employee-upload-test-1";
const USER_ID = "user-upload-test-1";
const uploadDirectory = path.join(__dirname, "../uploads/documents");

async function startApp(t) {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindUser = User.findById;
  const originalFindEmployee = Employee.findById;
  const originalEmployeeExists = Employee.exists;

  process.env.JWT_SECRET = JWT_SECRET;

  const employee = {
    _id: EMPLOYEE_ID,
    status: "Active",
    documents: [],
    save: async () => {},
  };

  User.findById = async (id) => (
    String(id) === USER_ID
      ? {
          _id: USER_ID,
          role: "Employee",
          isActive: true,
          employee: EMPLOYEE_ID,
          email: "employee-upload-test@example.com",
        }
      : null
  );

  Employee.findById = async (id) => (
    String(id) === EMPLOYEE_ID ? employee : null
  );

  Employee.exists = async ({ _id }) => (
    String(_id) === EMPLOYEE_ID ? { _id: EMPLOYEE_ID } : null
  );

  const app = express();
  app.use("/api/employees", employeeRoutes);
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  const address = server.address();
  const baseUrl = "http://127.0.0.1:" + address.port;

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    User.findById = originalFindUser;
    Employee.findById = originalFindEmployee;
    Employee.exists = originalEmployeeExists;
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalSecret;
    }
  });

  const token = jwt.sign({ id: USER_ID }, JWT_SECRET);
  return { baseUrl, token, employee };
}

function makeForm({
  name = "Employment document",
  bytes = Buffer.from("%PDF-1.7\nvalid test PDF"),
  filename = "employment.pdf",
  mimeType = "application/pdf",
  includeFile = true,
} = {}) {
  const form = new FormData();
  form.append("documentName", name);
  if (includeFile) {
    form.append(
      "documentFile",
      new Blob([bytes], { type: mimeType }),
      filename
    );
  }
  return form;
}

test("real document route rejects requests without authentication", async (t) => {
  const { baseUrl } = await startApp(t);
  const response = await fetch(
    baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents",
    { method: "POST" }
  );

  assert.equal(response.status, 401);
  assert.match((await response.json()).message, /authentication required/i);
});

test("real document route blocks an employee uploading to another profile before Multer runs", async (t) => {
  const { baseUrl, token } = await startApp(t);
  const response = await fetch(
    baseUrl + "/api/employees/another-employee/documents",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: makeForm(),
    }
  );

  assert.equal(response.status, 403);
  assert.match((await response.json()).message, /only access your own/i);
});

test("real document route accepts a valid multipart upload for the employee's own profile", async (t) => {
  const { baseUrl, token, employee } = await startApp(t);
  const response = await fetch(
    baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: makeForm(),
    }
  );
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.documentName, "Employment document");
  assert.equal(body.fileName, "employment.pdf");
  assert.match(body.fileUrl, /^\/uploads\/documents\//);
  assert.equal(employee.documents.length, 1);

  const storedPath = path.join(uploadDirectory, path.basename(body.fileUrl));
  t.after(() => {
    if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
  });
  assert.equal(fs.existsSync(storedPath), true);
});

test("real document route rejects a file whose content does not match its PDF extension and removes it", async (t) => {
  const { baseUrl, token, employee } = await startApp(t);
  const before = new Set(
    fs.existsSync(uploadDirectory) ? fs.readdirSync(uploadDirectory) : []
  );

  const response = await fetch(
    baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: makeForm({ bytes: Buffer.from("not really a PDF") }),
    }
  );

  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /content does not match/i);
  assert.equal(employee.documents.length, 0);

  const after = fs.existsSync(uploadDirectory)
    ? fs.readdirSync(uploadDirectory)
    : [];
  assert.deepEqual(after.filter((filename) => !before.has(filename)), []);
});

test("real document route rejects multipart uploads larger than 10 MiB", async (t) => {
  const { baseUrl, token, employee } = await startApp(t);
  const response = await fetch(
    baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: makeForm({
        bytes: Buffer.alloc(10 * 1024 * 1024 + 1, 0x41),
      }),
    }
  );

  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /too large|max 10 mb/i);
  assert.equal(employee.documents.length, 0);
});
