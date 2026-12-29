const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

const User = require("../models/User");
const Employee = require("../models/Employee");
const authMiddleware = require("../middleware/authMiddleware");

process.env.JWT_SECRET = "auth-middleware-test-secret";

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function token(payload = { id: "user-1", role: "Employee" }, options = {}) {
  return jwt.sign(payload, process.env.JWT_SECRET, options);
}

function stubModels(t, { user = null, employeeById = null, employeeByEmail = null } = {}) {
  const originalUserFindById = User.findById;
  const originalEmployeeFindById = Employee.findById;
  const originalEmployeeFindOne = Employee.findOne;

  let userLookups = 0;
  let employeeIdLookups = 0;
  let employeeEmailLookups = 0;

  User.findById = async () => { userLookups += 1; return user; };
  Employee.findById = async () => { employeeIdLookups += 1; return employeeById; };
  Employee.findOne = async () => { employeeEmailLookups += 1; return employeeByEmail; };

  t.after(() => {
    User.findById = originalUserFindById;
    Employee.findById = originalEmployeeFindById;
    Employee.findOne = originalEmployeeFindOne;
  });

  return {
    userLookups: () => userLookups,
    employeeIdLookups: () => employeeIdLookups,
    employeeEmailLookups: () => employeeEmailLookups,
  };
}

async function invoke(req, t, models) {
  const res = response();
  let nextCalled = false;
  await authMiddleware(req, res, () => { nextCalled = true; });
  return { res, nextCalled, calls: models };
}

test("rejects requests without a Bearer token", async (t) => {
  const calls = stubModels(t);
  const { res, nextCalled } = await invoke({ headers: {} }, t, calls);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Authentication required");
  assert.equal(nextCalled, false);
  assert.equal(calls.userLookups(), 0);
});

test("rejects an invalid JWT", async (t) => {
  const calls = stubModels(t);
  const { res, nextCalled } = await invoke({
    headers: { authorization: "Bearer not-a-valid-token" },
  }, t, calls);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Invalid authentication token");
  assert.equal(nextCalled, false);
  assert.equal(calls.userLookups(), 0);
});

test("rejects an expired JWT", async (t) => {
  const calls = stubModels(t);
  const expired = token({ id: "user-1" }, { expiresIn: -1 });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${expired}` },
  }, t, calls);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.message, /session has expired/i);
  assert.equal(nextCalled, false);
});

test("rejects a valid JWT without a user id", async (t) => {
  const calls = stubModels(t);
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token({ role: "Admin" })}` },
  }, t, calls);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Invalid authentication token");
  assert.equal(nextCalled, false);
});

test("rejects a token when its user no longer exists", async (t) => {
  const calls = stubModels(t, { user: null });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token()}` },
  }, t, calls);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "User account not found");
  assert.equal(nextCalled, false);
  assert.equal(calls.userLookups(), 1);
});

test("rejects an inactive user even when the JWT claims an active role", async (t) => {
  const calls = stubModels(t, {
    user: { _id: "user-1", role: "Employee", isActive: false },
  });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token({ id: "user-1", role: "Admin" })}` },
  }, t, calls);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Your account is inactive");
  assert.equal(nextCalled, false);
  assert.equal(calls.employeeIdLookups(), 0);
});

test("rejects HR accounts that have not been approved", async (t) => {
  const calls = stubModels(t, {
    user: { _id: "user-1", role: "HR", isActive: true, registrationStatus: "Pending" },
  });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token()}` },
  }, t, calls);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Your HR account is not approved");
  assert.equal(nextCalled, false);
  assert.equal(calls.employeeIdLookups(), 0);
});

test("uses the current database role rather than a stale JWT role", async (t) => {
  const employee = { _id: "employee-1", status: "Active" };
  const calls = stubModels(t, {
    user: { _id: "user-1", role: "Employee", isActive: true, employee: "employee-1", email: "person@example.com" },
    employeeById: employee,
  });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token({ id: "user-1", role: "Admin" })}` },
  }, t, calls);
  assert.equal(res.statusCode, 200);
  assert.equal(nextCalled, true);
  assert.deepEqual(res.body, undefined);
  assert.equal(calls.employeeIdLookups(), 1);
});

test("rejects an employee whose profile no longer exists", async (t) => {
  const calls = stubModels(t, {
    user: { _id: "user-1", role: "Employee", isActive: true, employee: "employee-1" },
  });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token()}` },
  }, t, calls);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Your Employee Profile was not found");
  assert.equal(nextCalled, false);
});

test("rejects an employee with an inactive employee profile", async (t) => {
  const calls = stubModels(t, {
    user: { _id: "user-1", role: "Employee", isActive: true, employee: "employee-1" },
    employeeById: { _id: "employee-1", status: "Inactive" },
  });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token()}` },
  }, t, calls);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Your account is inactive");
  assert.equal(nextCalled, false);
});

test("accepts an active employee and builds req.user from database values", async (t) => {
  const employee = { _id: "employee-1", status: "Active" };
  const calls = stubModels(t, {
    user: { _id: "user-1", role: "Employee", isActive: true, employee: "employee-1", email: "person@example.com" },
    employeeById: employee,
  });
  const req = { headers: { authorization: `Bearer ${token({ id: "user-1", role: "Admin" })}` } };
  const res = response();
  let nextCalled = false;
  await authMiddleware(req, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 200);
  assert.equal(nextCalled, true);
  assert.deepEqual(req.user, {
    id: "user-1",
    role: "Employee",
    employeeId: "employee-1",
    email: "person@example.com",
  });
  assert.equal(calls.employeeIdLookups(), 1);
});

test("Admin falls back to email lookup and repairs a broken employee link", async (t) => {
  let saved = false;
  const user = {
    _id: "user-admin",
    role: "Admin",
    isActive: true,
    employee: "stale-employee-id",
    email: " ADMIN@EXAMPLE.COM ",
    async save() { saved = true; },
  };
  const employee = { _id: "employee-admin", status: "Active" };
  const calls = stubModels(t, { user, employeeById: null, employeeByEmail: employee });
  const req = { headers: { authorization: `Bearer ${token()}` } };
  const res = response();
  let nextCalled = false;
  await authMiddleware(req, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 200);
  assert.equal(nextCalled, true);
  assert.equal(calls.employeeEmailLookups(), 1);
  assert.equal(user.employee, "employee-admin");
  assert.equal(saved, true);
  assert.deepEqual(req.user, {
    id: "user-admin",
    role: "Admin",
    employeeId: "employee-admin",
    email: " ADMIN@EXAMPLE.COM ",
  });
});

test("rejects unknown database roles", async (t) => {
  const calls = stubModels(t, {
    user: { _id: "user-1", role: "Superuser", isActive: true },
  });
  const { res, nextCalled } = await invoke({
    headers: { authorization: `Bearer ${token()}` },
  }, t, calls);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Invalid user role");
  assert.equal(nextCalled, false);
});
