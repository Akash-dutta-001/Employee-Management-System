const test = require("node:test");
const assert = require("node:assert/strict");

const Employee = require("../models/Employee");
const controller = require("../controllers/leaveController");

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function employeeRecord(overrides = {}) {
  const leaves = [];
  leaves.id = (id) => leaves.find((leave) => leave._id === id) || null;
  const employee = {
    _id: "employee-1",
    name: "Ada Lovelace",
    role: "Employee",
    leaves,
    save: async () => { employee.saved = true; },
    ...overrides,
  };
  return employee;
}

function stubFindById(t, record) {
  const original = Employee.findById;
  let calls = 0;
  Employee.findById = async () => { calls += 1; return record; };
  t.after(() => { Employee.findById = original; });
  return () => calls;
}

test("employee cannot read another employee's leave records", async (t) => {
  const calls = stubFindById(t, employeeRecord());
  const res = response();

  await controller.getLeaves({
    params: { employeeId: "employee-2" },
    user: { role: "Employee", employeeId: "employee-1" },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /own leave records/i);
  assert.equal(calls(), 0);
});

test("leave application is always created as Pending", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.createLeave({
    params: { employeeId: "employee-1" },
    user: { role: "Employee", employeeId: "employee-1" },
    body: {
      leaveType: "Casual Leave",
      startDate: "2026-12-30",
      endDate: "2026-12-31",
      reason: "Personal work",
      status: "Approved",
    },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.status, "Pending");
  assert.equal(res.body.reason, "Personal work");
  assert.equal(employee.saved, true);
});

test("HR cannot apply for leave on another employee's profile", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.createLeave({
    params: { employeeId: "employee-2" },
    user: { role: "HR", employeeId: "employee-1" },
    body: {
      leaveType: "Casual Leave",
      startDate: "2026-12-30",
      endDate: "2026-12-31",
    },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(employee.leaves.length, 0);
  assert.equal(employee.saved, undefined);
});

test("leave application rejects an end date before its start date", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.createLeave({
    params: { employeeId: "employee-1" },
    user: { role: "Employee", employeeId: "employee-1" },
    body: {
      leaveType: "Casual Leave",
      startDate: "2026-12-31",
      endDate: "2026-12-30",
    },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /before start date/i);
  assert.equal(employee.leaves.length, 0);
});

test("HR cannot approve leave belonging to an HR employee", async (t) => {
  const leave = {
    _id: "leave-1",
    status: "Pending",
    approvedAt: null,
    rejectionReason: "",
  };
  const employee = employeeRecord({ role: "HR" });
  employee.leaves.push(leave);
  stubFindById(t, employee);
  const res = response();

  await controller.updateLeave({
    params: { employeeId: "employee-1", leaveId: "leave-1" },
    user: { role: "HR", employeeId: "hr-1" },
    body: { status: "Approved" },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(leave.status, "Pending");
  assert.equal(employee.saved, undefined);
});

test("HR can approve an employee leave and clears its rejection reason", async (t) => {
  const leave = {
    _id: "leave-1",
    status: "Rejected",
    approvedAt: null,
    rejectionReason: "Missing details",
  };
  const employee = employeeRecord();
  employee.leaves.push(leave);
  stubFindById(t, employee);
  const res = response();

  await controller.updateLeave({
    params: { employeeId: "employee-1", leaveId: "leave-1" },
    user: { role: "HR", employeeId: "hr-1" },
    body: { status: "Approved" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(leave.status, "Approved");
  assert.ok(leave.approvedAt instanceof Date);
  assert.equal(leave.rejectionReason, "");
  assert.equal(employee.saved, true);
});

test("employee cannot modify a leave request", async (t) => {
  const leave = { _id: "leave-1", status: "Pending" };
  const employee = employeeRecord();
  employee.leaves.push(leave);
  stubFindById(t, employee);
  const res = response();

  await controller.updateLeave({
    params: { employeeId: "employee-1", leaveId: "leave-1" },
    user: { role: "Employee", employeeId: "employee-1" },
    body: { status: "Approved" },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(leave.status, "Pending");
  assert.equal(employee.saved, undefined);
});
