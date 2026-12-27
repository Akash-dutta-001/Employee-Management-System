# EmployeeHub — Employee Management System

EmployeeHub is a MERN application for managing employee operations across Admin, HR and Employee roles. The repository contains a React 19 + Vite frontend and an Express 5 + MongoDB backend.

## Features

- Authentication, email verification, password reset and protected routes.
- Role-based access control and employee-level ownership checks.
- Employee profile and lifecycle management.
- Attendance records.
- Leave requests and role-aware approval workflows.
- Task assignment and task status management.
- Payroll records and payment status workflows.
- Performance reviews and reports.
- Employee document upload and authenticated document retrieval.
- Dashboard, settings and responsive application navigation.
- Request timing / request IDs and rate-limited authentication endpoints.

## Roles and access model

| Role | Typical capabilities implemented in route guards |
|---|---|
| Admin | Manage employees and system records; administrative approval and configuration actions |
| HR | Manage HR workflows such as employee operations, leave and payroll within permission rules |
| Employee | Access own profile and permitted personal records such as attendance, leave, tasks and payroll |

Authorization is enforced on the backend. The frontend route guards are a user-experience layer and should not be treated as the security boundary.

## Architecture

```mermaid
flowchart LR
    Browser[React 19 + Vite] -->|VITE_API_URL| API[Express 5 API]
    API --> Auth[Authentication + RBAC middleware]
    Auth --> Routes[Employee / Leave / Task / Payroll routes]
    Routes --> Controllers[Controllers]
    Controllers --> DB[(MongoDB via Mongoose)]
    Routes --> Files[Private document storage]
```

Uploaded documents are not served as a public static directory. The backend streams them through an authenticated employee-document route with ownership / role checks.

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite, React Router, Axios, Tailwind CSS, Recharts, Lucide |
| Backend | Node.js, Express 5, CommonJS |
| Database | MongoDB, Mongoose |
| Authentication | JWT, bcryptjs, email verification and password-reset flows |
| Uploads | Multer with extension/MIME validation and file-signature checks |
| Quality tools | ESLint, Vite production build |

## Run locally

### Prerequisites

- Node.js and npm
- MongoDB connection string
- Email provider credentials if you want to exercise email verification and password-reset flows

### 1. Backend

Create `backend/.env`:

```dotenv
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/employeehub
JWT_SECRET=replace-with-a-long-random-secret
FRONTEND_URL=http://localhost:5173
BREVO_API_KEY=
BREVO_FROM_EMAIL=
BREVO_FROM_NAME=EmployeeHub
ADMIN_NAME=Local Admin
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace-with-a-strong-password
```

Install and run:

```bash
cd backend
npm install
npm run dev
```

Create the initial Admin only after reviewing the seed script and using local development credentials:

```bash
node seedAdmin.js
```

### 2. Frontend

Create `frontend/.env.development`:

```dotenv
VITE_API_URL=http://localhost:5000/api
```

Then run:

```bash
cd frontend
npm install
npm run dev
```

Open the local Vite URL printed in the terminal.

## API route groups

All paths below are mounted under `/api`.

| Route group | Examples | Purpose |
|---|---|---|
| `/auth` | `POST /register`, `POST /login`, `GET /me`, password reset and email verification | Authentication and account workflows |
| `/employees` | Employee CRUD, attendance, performance and documents | Employee operations |
| `/employees/:employeeId/leaves` | GET / POST / PUT / DELETE | Leave request workflows |
| `/employees/:employeeId/tasks` | GET / POST / PUT / DELETE | Task workflows |
| `/payroll` | GET / POST / PUT / DELETE, `PATCH /:id/pay` | Payroll management |

Consult `backend/routes/` for the exact route guards and controller behavior.

## Security notes

- Keep `backend/.env` out of version control. Never publish JWT secrets, email-provider keys or administrator passwords.
- Use a unique strong `JWT_SECRET` and strong local administrator credentials.
- Uploaded documents are private and must remain behind authenticated routes.
- The seed script `backend/seed.js` can delete user/employee data; inspect its guard conditions and never run it against production.
- Configure CORS, trusted proxy behavior, HTTPS and persistent private file storage for the actual deployment environment.

## Quality checks

Frontend scripts available in `frontend/package.json`:

```bash
cd frontend
npm run build
npm run lint
```

The backend currently exposes `start` and `dev` scripts; a repeatable backend test suite is not yet configured in the repository. Build/lint checks do not replace API integration tests for authentication, authorization, leave approvals, payroll access and document privacy.

## Next improvements

- Add backend unit and API integration tests, especially for role/ownership boundaries.
- Add CI to run frontend build/lint and backend checks on every pull request.
- Add sanitized screenshots or a short demo video.
- Document exact permission matrices and seed-safe local demo accounts.
- Add a deployment guide covering database, email, private file storage and backup configuration.

---

A full-stack project focused on role-based workflows, data access boundaries and practical business operations.
