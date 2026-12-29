const test = require("node:test");
const assert = require("node:assert/strict");

const Employee = require("../models/Employee");
const controller = require("../controllers/attendanceController");

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function employeeRecord() {
  const attendance = [];
  attendance.id = (id) => attendance.find((record) => record._id === id) || null;
  const employee = {
    attendance,
    save: async () => { employee.saved = true; },
  };
  return employee;
}

function stubFindById(t, record) {
  const original = Employee.findById;
  Employee.findById = async () => record;
  t.after(() => { Employee.findById = original; });
}

test("attendance creation requires a date", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.createAttendance({
    params: { employeeId: "employee-1" },
    body: { status: "Present" },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /date is required/i);
  assert.equal(employee.attendance.length, 0);
  assert.equal(employee.saved, undefined);
});

test("attendance creation rejects a duplicate date", async (t) => {
  const employee = employeeRecord();
  employee.attendance.push({ date: "2026-12-29" });
  stubFindById(t, employee);
  const res = response();

  await controller.createAttendance({
    params: { employeeId: "employee-1" },
    body: { date: "2026-12-29" },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /already exists/i);
  assert.equal(employee.attendance.length, 1);
});

test("attendance creation applies defaults and saves the record", async (t) => {
  const employee = employeeRecord();
  stubFindById(t, employee);
  const res = response();

  await controller.createAttendance({
    params: { employeeId: "employee-1" },
    body: { date: "2026-12-29", hours: "7.5", note: "Office" },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.attendance.date, "2026-12-29");
  assert.equal(res.body.attendance.status, "Present");
  assert.equal(res.body.attendance.hours, 7.5);
  assert.equal(employee.saved, true);
});

test("attendance update rejects a date already used by another record", async (t) => {
  const employee = employeeRecord();
  employee.attendance.push({ _id: "attendance-1", date: "2026-12-28" });
  employee.attendance.push({ _id: "attendance-2", date: "2026-12-29" });
  stubFindById(t, employee);
  const res = response();

  await controller.updateAttendance({
    params: { employeeId: "employee-1", attendanceId: "attendance-1" },
    body: { date: "2026-12-29" },
  }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(employee.attendance[0].date, "2026-12-28");
  assert.equal(employee.saved, undefined);
});

test("attendance update changes supplied fields and persists", async (t) => {
  const employee = employeeRecord();
  employee.attendance.push({
    _id: "attendance-1",
    date: "2026-12-28",
    status: "Present",
    hours: 8,
  });
  stubFindById(t, employee);
  const res = response();

  await controller.updateAttendance({
    params: { employeeId: "employee-1", attendanceId: "attendance-1" },
    body: { status: "Half Day", hours: "4" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.attendance.status, "Half Day");
  assert.equal(res.body.attendance.hours, 4);
  assert.equal(employee.saved, true);
});

test("attendance deletion removes the selected record and persists", async (t) => {
  const employee = employeeRecord();
  const record = {
    _id: "attendance-1",
    date: "2026-12-28",
    deleteOne() {
      const index = employee.attendance.indexOf(record);
      employee.attendance.splice(index, 1);
    },
  };
  employee.attendance.push(record);
  stubFindById(t, employee);
  const res = response();

  await controller.deleteAttendance({
    params: { employeeId: "employee-1", attendanceId: "attendance-1" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(employee.attendance.length, 0);
  assert.equal(employee.saved, true);
});

test("attendance controller returns 404 when employee does not exist", async (t) => {
  stubFindById(t, null);
  const res = response();

  await controller.getAttendance({
    params: { employeeId: "missing" },
  }, res);

  assert.equal(res.statusCode, 404);
  assert.match(res.body.message, /employee not found/i);
});
