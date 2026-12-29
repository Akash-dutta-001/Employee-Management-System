const test = require("node:test");
const assert = require("node:assert/strict");

const Employee = require("../models/Employee");
const employeeAccessMiddleware = require("../middleware/employeeAccessMiddleware");

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function stubExists(t, result) {
  const original = Employee.exists;
  let calls = 0;
  Employee.exists = async () => { calls += 1; return result; };
  t.after(() => { Employee.exists = original; });
  return () => calls;
}

test("employee can access their own linked employee profile", async (t) => {
  const calls = stubExists(t, { _id: "employee-1" });
  const res = response();
  let continued = false;

  await employeeAccessMiddleware({
    params: { employeeId: "employee-1" },
    user: { role: "Employee", employeeId: "employee-1" },
  }, res, () => { continued = true; });

  assert.equal(continued, true);
  assert.equal(res.statusCode, 200);
  assert.equal(calls(), 1);
});

test("employee cannot access another employee profile", async (t) => {
  const calls = stubExists(t, { _id: "employee-2" });
  const res = response();
  let continued = false;

  await employeeAccessMiddleware({
    params: { employeeId: "employee-2" },
    user: { role: "Employee", employeeId: "employee-1" },
  }, res, () => { continued = true; });

  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /only access your own/i);
  assert.equal(continued, false);
  assert.equal(calls(), 0);
});

test("employee without a linked profile is forbidden", async (t) => {
  const calls = stubExists(t, null);
  const res = response();

  await employeeAccessMiddleware({
    params: { employeeId: "employee-1" },
    user: { role: "Employee" },
  }, res, () => assert.fail("next should not be called"));

  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /not linked/i);
  assert.equal(calls(), 0);
});

test("HR passes employee ownership middleware", async (t) => {
  const calls = stubExists(t, null);
  const res = response();
  let continued = false;

  await employeeAccessMiddleware({
    params: { employeeId: "employee-2" },
    user: { role: "HR" },
  }, res, () => { continued = true; });

  assert.equal(continued, true);
  assert.equal(calls(), 0);
});

test("employee access returns 404 when the linked profile no longer exists", async (t) => {
  stubExists(t, null);
  const res = response();

  await employeeAccessMiddleware({
    params: { employeeId: "employee-1" },
    user: { role: "Employee", employeeId: "employee-1" },
  }, res, () => assert.fail("next should not be called"));

  assert.equal(res.statusCode, 404);
  assert.match(res.body.message, /profile not found/i);
});

test("employee access requires an employee identifier", async (t) => {
  stubExists(t, null);
  const res = response();

  await employeeAccessMiddleware({
    params: {},
    user: { role: "Employee", employeeId: "employee-1" },
  }, res, () => assert.fail("next should not be called"));

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /employee id is required/i);
});
