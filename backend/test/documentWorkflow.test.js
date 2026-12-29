const test = require("node:test");
const assert = require("node:assert/strict");

const Employee = require("../models/Employee");
const controller = require("../controllers/employeeController");

function response() {
  return {
    statusCode: 200,
    body: undefined,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    sendFile(filePath) { this.sentFile = filePath; return this; },
  };
}

function employeeRecord(documents = []) {
  documents.id = (id) => documents.find((document) => document._id === id) || null;
  const employee = {
    documents,
    save: async () => { employee.saved = true; },
  };
  return employee;
}

function stubFindById(t, record) {
  const original = Employee.findById;
  Employee.findById = async () => record;
  t.after(() => { Employee.findById = original; });
}

test("document listing returns the employee's documents", async (t) => {
  const documents = [{ _id: "doc-1", documentName: "Resume" }];
  stubFindById(t, employeeRecord(documents));
  const res = response();

  await controller.getDocuments({ params: { employeeId: "employee-1" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, documents);
});

test("document listing returns 404 when the employee does not exist", async (t) => {
  stubFindById(t, null);
  const res = response();

  await controller.getDocuments({ params: { employeeId: "missing" } }, res);

  assert.equal(res.statusCode, 404);
  assert.match(res.body.message, /employee not found/i);
});

test("document creation requires a document name", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.createDocument({
    params: { employeeId: "employee-1" },
    body: { documentType: "Resume" },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /document name is required/i);
  assert.equal(employee.documents.length, 0);
  assert.equal(employee.saved, undefined);
});

test("document creation stores metadata and optional file details", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.createDocument({
    params: { employeeId: "employee-1" },
    body: {
      documentName: "Updated Resume",
      documentType: "Resume",
      documentNumber: "RES-001",
    },
    file: {
      originalname: "resume.pdf",
      filename: "stored-resume.pdf",
    },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.documentName, "Updated Resume");
  assert.equal(res.body.documentType, "Resume");
  assert.equal(res.body.documentNumber, "RES-001");
  assert.equal(res.body.fileName, "resume.pdf");
  assert.equal(res.body.fileUrl, "/uploads/documents/stored-resume.pdf");
  assert.equal(employee.saved, true);
});

test("document creation returns 404 when the employee is missing", async (t) => {
  stubFindById(t, null);
  const res = response();

  await controller.createDocument({
    params: { employeeId: "missing" },
    body: { documentName: "Resume" },
  }, res);

  assert.equal(res.statusCode, 404);
  assert.match(res.body.message, /employee not found/i);
});

test("document update returns 404 when the document is missing", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.updateDocument({
    params: { employeeId: "employee-1", documentId: "missing" },
    body: { documentName: "Updated Resume" },
  }, res);

  assert.equal(res.statusCode, 404);
  assert.match(res.body.message, /document not found/i);
  assert.equal(employee.saved, undefined);
});

test("document update validates name and persists metadata", async (t) => {
  const document = {
    _id: "doc-1",
    documentName: "Old Resume",
    documentType: "Other",
    documentNumber: "",
    issueDate: "",
    expiryDate: "",
    fileName: "resume.pdf",
    fileUrl: "/uploads/documents/resume.pdf",
  };
  const employee = employeeRecord([document]);
  stubFindById(t, employee);
  const res = response();

  await controller.updateDocument({
    params: { employeeId: "employee-1", documentId: "doc-1" },
    body: {
      documentName: "New Resume",
      documentType: "Resume",
      documentNumber: "R-22",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.documentName, "New Resume");
  assert.equal(res.body.documentType, "Resume");
  assert.equal(res.body.documentNumber, "R-22");
  assert.equal(employee.saved, true);
  assert.equal(document.fileUrl, "/uploads/documents/resume.pdf");
});

test("document deletion removes the selected metadata and persists", async (t) => {
  const employee = employeeRecord();
  const document = {
    _id: "doc-1",
    fileUrl: "",
    deleteOne() {
      const index = employee.documents.indexOf(document);
      employee.documents.splice(index, 1);
    },
  };
  employee.documents.push(document);
  stubFindById(t, employee);
  const res = response();

  await controller.deleteDocument({
    params: { employeeId: "employee-1", documentId: "doc-1" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.match(res.body.message, /deleted successfully/i);
  assert.equal(employee.documents.length, 0);
  assert.equal(employee.saved, true);
});
