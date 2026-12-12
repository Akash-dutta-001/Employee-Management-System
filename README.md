# EmployeeHub

Employee management system (MERN): employees, attendance, leave, payroll, tasks,
performance reviews and documents, with Admin / HR / Employee roles.

## Structure

- `frontend/` – React 19 + Vite + Tailwind
- `backend/` – Express 5 + MongoDB (Mongoose), JWT auth

## Run locally

Backend (`backend/.env`, never commit it):

```
PORT=5000
MONGO_URI=...
JWT_SECRET=...            # long random string
FRONTEND_URL=http://localhost:5173
BREVO_API_KEY=...
BREVO_FROM_EMAIL=...
BREVO_FROM_NAME=EmployeeHub
ADMIN_NAME=...            # used by seedAdmin.js
ADMIN_EMAIL=...
ADMIN_PASSWORD=...        # at least 12 characters
```

```
cd backend && npm install && npm run dev
node seedAdmin.js         # creates the first Admin
```

Frontend (`frontend/.env.development`):

```
VITE_API_URL=http://localhost:5000/api
```

```
cd frontend && npm install && npm run dev
```

## Notes

- `backend/seed.js` wipes all employees and users. It only runs with
  `ALLOW_SEED=true` and never in production.
- Uploaded documents are not public. They are served through
  `GET /api/employees/:employeeId/documents/:documentId/file` (login required).
