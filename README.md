# University Schedule Management System

MERN stack web platform for managing student advising and schedules at the GUC.

## Project Structure

```
ACL_team/
├── backend/              Express + MongoDB (Mongoose) API
│   ├── controllers/      Route handler logic
│   ├── middleware/       Express middleware (auth, validation, ...)
│   ├── models/           Mongoose schemas
│   ├── routes/           Express routers (mounted in server.js)
│   ├── seed.js           Fills the database with evaluation data (npm run seed)
│   └── server.js         App entry point and database connection
└── frontend/             React (Vite)
    └── src/
        ├── components/   Reusable UI components
        ├── pages/        One component per page/route (registered in App.jsx)
        └── services/     API calls (use the shared axios instance in api.js)
```

## Getting Started

### Prerequisites
- Node.js (LTS)
- Git

### Setup

1. Clone the repository and pull the latest `main`:
   ```bash
   git checkout main
   git pull origin main
   ```
2. Backend:
   ```bash
   cd backend
   npm install
   ```
   Copy `backend/.env.example` to `backend/.env` and set `MONGO_URI` to the team's MongoDB Atlas connection string (shared privately, never committed).
3. Frontend:
   ```bash
   cd frontend
   npm install
   ```

### Running

Use two terminals:

```bash
# Terminal 1
cd backend
npm run dev      # http://localhost:5000

# Terminal 2
cd frontend
npm run dev      # http://localhost:5173
```

Open http://localhost:5173. The home page should show **Backend status: ok**.

The frontend calls the backend through relative `/api/...` URLs; Vite forwards them to `http://localhost:5000` during development.

## Git Workflow

1. `git checkout main` then `git pull origin main`
2. `git checkout -b feature/<feature-name>`
3. Commit often with meaningful messages
4. `git push -u origin feature/<feature-name>`
5. Open a Pull Request into `main` and ask a teammate to review
6. Do not force push or rebase shared branches
