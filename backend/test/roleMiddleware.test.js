const test = require("node:test");
const assert = require("node:assert/strict");

const { authorize, authorizeRoles, permissions } = require("../middleware/roleMiddleware");

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("Admin can delete employees", () => {
  let nextCalled = false;
  const res = responseRecorder();
  authorize("employees", "delete")(
    { user: { role: "Admin" } }, res, () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);
});

test("HR cannot delete employees", () => {
  let nextCalled = false;
  const res = responseRecorder();
  authorize("employees", "delete")(
    { user: { role: "HR" } }, res, () => { nextCalled = true; }
  );
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /permission/i);
});

test("Employee can only use own-scope employee permission", () => {
  assert.deepEqual(permissions.Employee.employees, ["view_own"]);
  let nextCalled = false;
  const res = responseRecorder();
  authorize("employees", "delete")(
    { user: { role: "Employee" } }, res, () => { nextCalled = true; }
  );
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("permission middleware rejects unauthenticated requests", () => {
  const res = responseRecorder();
  authorize("employees", "view")({}, res, () => assert.fail("next must not run"));
  assert.equal(res.statusCode, 401);
});

test("role middleware permits only explicitly listed roles", () => {
  let nextCalled = false;
  const res = responseRecorder();
  authorizeRoles("Admin", "HR")(
    { user: { role: "HR" } }, res, () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
});

test("role middleware rejects an unlisted role", () => {
  const res = responseRecorder();
  authorizeRoles("Admin")(
    { user: { role: "Employee" } }, res, () => assert.fail("next must not run")
  );
  assert.equal(res.statusCode, 403);
});

test("role middleware rejects missing authentication", () => {
  const res = responseRecorder();
  authorizeRoles("Admin")({}, res, () => assert.fail("next must not run"));
  assert.equal(res.statusCode, 401);
});
