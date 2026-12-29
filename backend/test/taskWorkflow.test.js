const test = require("node:test");
const assert = require("node:assert/strict");

const Employee = require("../models/Employee");
const {
  getTasks,
  createTask,
  updateTask,
  deleteTask,
} = require("../controllers/taskController");

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function stubFindById(t, employee) {
  const original = Employee.findById;
  const calls = [];
  Employee.findById = async (id) => {
    calls.push(id);
    return employee;
  };
  t.after(() => { Employee.findById = original; });
  return calls;
}

function makeEmployee(tasks = []) {
  return {
    _id: "employee-1",
    tasks,
    saved: false,
    async save() { this.saved = true; },
  };
}

function makeTask(id = "task-1") {
  return {
    _id: id,
    title: "Prepare report",
    description: "Monthly report",
    status: "Pending",
    priority: "Medium",
    dueDate: "",
    hours: 0,
    deleted: false,
    deleteOne() { this.deleted = true; },
  };
}

function attachTaskLookup(employee) {
  employee.tasks.id = (id) => employee.tasks.find((task) => String(task._id) === String(id));
  return employee;
}

test("employee can retrieve tasks from their own profile", async (t) => {
  const tasks = [makeTask()];
  const employee = attachTaskLookup(makeEmployee(tasks));
  const calls = stubFindById(t, employee);
  const req = {
    params: { employeeId: "employee-1" },
    user: { role: "Employee", employeeId: "employee-1" },
  };
  const res = response();

  await getTasks(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body, tasks);
  assert.deepEqual(calls, ["employee-1"]);
});

test("employee cannot retrieve tasks from another profile", async (t) => {
  const calls = stubFindById(t, makeEmployee());
  const req = {
    params: { employeeId: "employee-2" },
    user: { role: "Employee", employeeId: "employee-1" },
  };
  const res = response();

  await getTasks(req, res);

  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /only access your own tasks/i);
  assert.deepEqual(calls, []);
});

test("task listing returns 404 when employee does not exist", async (t) => {
  stubFindById(t, null);
  const res = response();

  await getTasks({
    params: { employeeId: "employee-1" },
    user: { role: "Admin" },
  }, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, "Employee not found");
});

test("task creation applies defaults and saves the employee", async (t) => {
  const employee = makeEmployee();
  stubFindById(t, employee);
  const res = response();

  await createTask({
    params: { employeeId: "employee-1" },
    user: { role: "Admin" },
    body: { title: "Review pull request", hours: "2" },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(employee.saved, true);
  assert.equal(employee.tasks.length, 1);
  assert.deepEqual(employee.tasks[0], {
    title: "Review pull request",
    description: "",
    status: "Pending",
    priority: "Medium",
    dueDate: "",
    hours: 2,
  });
});

test("task update changes only supplied fields and persists", async (t) => {
  const task = makeTask();
  const employee = attachTaskLookup(makeEmployee([task]));
  stubFindById(t, employee);
  const res = response();

  await updateTask({
    params: { employeeId: "employee-1", taskId: "task-1" },
    user: { role: "Employee", employeeId: "employee-1" },
    body: { status: "Completed", hours: "3.5" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(task.status, "Completed");
  assert.equal(task.hours, 3.5);
  assert.equal(task.title, "Prepare report");
  assert.equal(employee.saved, true);
  assert.equal(res.body, task);
});

test("task update rejects an employee targeting another profile", async (t) => {
  const calls = stubFindById(t, makeEmployee([makeTask()]));
  const res = response();

  await updateTask({
    params: { employeeId: "employee-2", taskId: "task-1" },
    user: { role: "Employee", employeeId: "employee-1" },
    body: { status: "Completed" },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.deepEqual(calls, []);
});

test("task deletion removes the selected task and persists", async (t) => {
  const task = makeTask();
  const employee = attachTaskLookup(makeEmployee([task]));
  stubFindById(t, employee);
  const res = response();

  await deleteTask({
    params: { employeeId: "employee-1", taskId: "task-1" },
    user: { role: "Employee", employeeId: "employee-1" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(task.deleted, true);
  assert.equal(employee.saved, true);
  assert.equal(res.body.message, "Task deleted successfully");
});

test("task update returns 404 when the task does not exist", async (t) => {
  const employee = attachTaskLookup(makeEmployee([]));
  stubFindById(t, employee);
  const res = response();

  await updateTask({
    params: { employeeId: "employee-1", taskId: "missing-task" },
    user: { role: "Admin" },
    body: { status: "Completed" },
  }, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, "Task not found");
});
