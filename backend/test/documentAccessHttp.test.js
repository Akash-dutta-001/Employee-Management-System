const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");

const User = require("../models/User");
const Employee = require("../models/Employee");
const employeeRoutes = require("../routes/employeeRoutes");

const JWT_SECRET = "document-access-http-test-secret";
const EMPLOYEE_ID = "employee-access-test-1";
const OTHER_EMPLOYEE_ID = "employee-access-test-2";
const USER_ID = "user-access-test-1";
const uploadDirectory = path.join(__dirname, "../uploads/documents");

function makeDocument(overrides = {}) {
  return {
    _id: "document-access-test-1",
    documentName: "Employment document",
    documentType: "Other",
    documentNumber: "",
    issueDate: "",
    expiryDate: "",
    fileName: "",
    fileUrl: "",
    deleteOne() {
      const index = this.employee.documents.indexOf(this);
      if (index !== -1) this.employee.documents.splice(index, 1);
    },
    ...overrides,
  };
}

async function startApp(t, { documents = [] } = {}) {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindUser = User.findById;
  const originalFindEmployee = Employee.findById;
  const originalEmployeeExists = Employee.exists;

  process.env.JWT_SECRET = JWT_SECRET;

  const employee = {
    _id: EMPLOYEE_ID,
    status: "Active",
    documents,
    save: async () => {},
  };

  documents.id = (id) => documents.find((document) => String(document._id) === String(id)) || null;
  for (const document of documents) {
    document.deleteOne = async () => {
      const index = documents.indexOf(document);
      if (index !== -1) documents.splice(index, 1);
    };
  }

  User.findById = async (id) => (
    String(id) === USER_ID
      ? {
          _id: USER_ID,
          role: "Employee",
          isActive: true,
          employee: EMPLOYEE_ID,
          email: "employee-access-test@example.com",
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
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const token = jwt.sign({ id: USER_ID }, JWT_SECRET);

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    User.findById = originalFindUser;
    Employee.findById = originalFindEmployee;
    Employee.exists = originalEmployeeExists;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  return { baseUrl, token, employee };
}

function auth(token) {
  return { Authorization: "Bearer " + token };
}

test("document read, update, and delete routes reject unauthenticated requests", async (t) => {
  const { baseUrl } = await startApp(t);
  const root = baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents";
  const requests = [
    fetch(root),
    fetch(root + "/document-access-test-1/file"),
    fetch(root + "/document-access-test-1", { method: "PUT" }),
    fetch(root + "/document-access-test-1", { method: "DELETE" }),
  ];

  const responses = await Promise.all(requests);
  assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401]);
});

test("employee cannot read, update, or delete documents on another employee profile", async (t) => {
  const { baseUrl, token } = await startApp(t);
  const root = baseUrl + "/api/employees/" + OTHER_EMPLOYEE_ID + "/documents";
  const form = new FormData();
  form.append("documentName", "Unauthorized replacement");
  form.append(
    "documentFile",
    new Blob([Buffer.from("%PDF-1.7\nnot stored")], { type: "application/pdf" }),
    "unauthorized.pdf"
  );

  const before = new Set(
    fs.existsSync(uploadDirectory) ? fs.readdirSync(uploadDirectory) : []
  );
  const responses = await Promise.all([
    fetch(root, { headers: auth(token) }),
    fetch(root + "/document-access-test-1/file", { headers: auth(token) }),
    fetch(root + "/document-access-test-1", {
      method: "PUT",
      headers: auth(token),
      body: form,
    }),
    fetch(root + "/document-access-test-1", {
      method: "DELETE",
      headers: auth(token),
    }),
  ]);

  assert.deepEqual(responses.map((response) => response.status), [403, 403, 403, 403]);
  for (const response of responses) {
    assert.match((await response.json()).message, /only access your own/i);
  }

  const after = fs.existsSync(uploadDirectory) ? fs.readdirSync(uploadDirectory) : [];
  assert.deepEqual(after.filter((filename) => !before.has(filename)), []);
});

test("employee can list and download a document from their own profile", async (t) => {
  fs.mkdirSync(uploadDirectory, { recursive: true });
  const filename = "document-access-" + randomUUID() + ".pdf";
  const storedPath = path.join(uploadDirectory, filename);
  fs.writeFileSync(storedPath, "%PDF-1.7\nHTTP download test");

  t.after(() => {
    if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
  });

  const document = makeDocument({
    fileName: "employment-record.pdf",
    fileUrl: "/uploads/documents/" + filename,
  });
  const { baseUrl, token } = await startApp(t, { documents: [document] });
  const root = baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents";

  const listResponse = await fetch(root, { headers: auth(token) });
  assert.equal(listResponse.status, 200);
  const listed = await listResponse.json();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].documentName, "Employment document");

  const fileResponse = await fetch(
    root + "/" + document._id + "/file?download=1",
    { headers: auth(token) }
  );
  assert.equal(fileResponse.status, 200);
  assert.equal(fileResponse.headers.get("content-type"), "application/pdf");
  assert.equal(fileResponse.headers.get("x-content-type-options"), "nosniff");
  assert.match(fileResponse.headers.get("content-disposition"), /^attachment;/);
  assert.equal(await fileResponse.text(), "%PDF-1.7\nHTTP download test");
});

test("employee can update and delete document metadata on their own profile", async (t) => {
  const document = makeDocument();
  const { baseUrl, token, employee } = await startApp(t, { documents: [document] });
  const url = baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents/" + document._id;
  const form = new FormData();
  form.append("documentName", "Updated employment document");
  form.append("documentType", "Offer Letter");

  const updateResponse = await fetch(url, {
    method: "PUT",
    headers: auth(token),
    body: form,
  });
  assert.equal(updateResponse.status, 200);
  const updated = await updateResponse.json();
  assert.equal(updated.documentName, "Updated employment document");
  assert.equal(updated.documentType, "Offer Letter");

  const deleteResponse = await fetch(url, {
    method: "DELETE",
    headers: auth(token),
  });
  assert.equal(deleteResponse.status, 200);
  assert.match((await deleteResponse.json()).message, /deleted successfully/i);
  assert.equal(employee.documents.length, 0);
});


async function waitForFileRemoval(filePath) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!fs.existsSync(filePath)) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !fs.existsSync(filePath);
}

test("deleting a document also removes its stored file", async (t) => {
  fs.mkdirSync(uploadDirectory, { recursive: true });
  const filename = "document-delete-" + randomUUID() + ".pdf";
  const storedPath = path.join(uploadDirectory, filename);
  fs.writeFileSync(storedPath, "%PDF-1.7\nfile cleanup test");

  t.after(() => {
    if (fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
  });

  const document = makeDocument({
    fileName: "delete-me.pdf",
    fileUrl: "/uploads/documents/" + filename,
  });
  const { baseUrl, token, employee } = await startApp(t, { documents: [document] });
  const response = await fetch(
    baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents/" + document._id,
    { method: "DELETE", headers: auth(token) }
  );

  assert.equal(response.status, 200);
  assert.equal(employee.documents.length, 0);
  assert.equal(await waitForFileRemoval(storedPath), true);
});

test("replacing a document file removes the old file and stores the new file", async (t) => {
  fs.mkdirSync(uploadDirectory, { recursive: true });
  const oldFilename = "document-replace-old-" + randomUUID() + ".pdf";
  const oldPath = path.join(uploadDirectory, oldFilename);
  fs.writeFileSync(oldPath, "%PDF-1.7\nold document");

  let newPath;
  t.after(() => {
    for (const filePath of [oldPath, newPath]) {
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
  });

  const document = makeDocument({
    fileName: "old-employment-record.pdf",
    fileUrl: "/uploads/documents/" + oldFilename,
  });
  const { baseUrl, token } = await startApp(t, { documents: [document] });
  const form = new FormData();
  form.append("documentName", "Updated employment document");
  form.append(
    "documentFile",
    new Blob([Buffer.from("%PDF-1.7\nreplacement document")], {
      type: "application/pdf",
    }),
    "replacement.pdf"
  );

  const response = await fetch(
    baseUrl + "/api/employees/" + EMPLOYEE_ID + "/documents/" + document._id,
    {
      method: "PUT",
      headers: auth(token),
      body: form,
    }
  );
  assert.equal(response.status, 200);
  const updated = await response.json();
  assert.equal(updated.fileName, "replacement.pdf");
  assert.match(updated.fileUrl, /^\/uploads\/documents\//);

  newPath = path.join(uploadDirectory, path.basename(updated.fileUrl));
  assert.equal(fs.existsSync(newPath), true);
  assert.equal(await waitForFileRemoval(oldPath), true);
});
