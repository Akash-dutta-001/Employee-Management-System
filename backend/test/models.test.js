const test = require("node:test");
const assert = require("node:assert/strict");

const Employee = require("../models/Employee");
const User = require("../models/User");

test("Employee requires name, role, department and email", () => {
  const employee = new Employee({});
  const error = employee.validateSync();
  assert.ok(error);
  for (const field of ["name", "role", "department", "email"]) {
    assert.ok(error.errors[field], `expected ${field} validation error`);
  }
});

test("Employee normalizes email and defaults status to Inactive", () => {
  const employee = new Employee({
    name: "Ada Lovelace",
    role: "Engineer",
    department: "Engineering",
    email: " ADA@EXAMPLE.COM ",
  });
  assert.equal(employee.email, "ada@example.com");
  assert.equal(employee.status, "Inactive");
  assert.equal(employee.validateSync(), undefined);
});

test("Employee rejects an unsupported status", () => {
  const employee = new Employee({
    name: "Ada",
    role: "Engineer",
    department: "Engineering",
    email: "ada@example.com",
    status: "Suspended",
  });
  assert.ok(employee.validateSync().errors.status);
});

test("User defaults to Employee role and inactive status", () => {
  const user = new User({
    name: "Sam",
    email: "sam@example.com",
    password: "secure-password",
  });
  assert.equal(user.role, "Employee");
  assert.equal(user.isActive, false);
  assert.equal(user.registrationStatus, "Approved");
});

test("User rejects unsupported roles", () => {
  const user = new User({
    name: "Sam",
    email: "sam@example.com",
    password: "secure-password",
    role: "Superuser",
  });
  assert.ok(user.validateSync().errors.role);
});
