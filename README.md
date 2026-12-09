# University Schedule Management System

A MERN web platform that manages student advising and weekly schedules at the German University in Cairo (GUC). Administrators, coordinators, advisors, and students each get their own tools, from building course offerings to paying for extra credit hours.

## Motivation

Registration at a large university involves many people and many rules: which courses a student may take, which lecture, tutorial and lab slots fit together, who approves a change, and what extra credit hours cost. Doing this with spreadsheets and email causes clashes, lost requests and unclear responsibility.

This project puts the whole flow in one place:

- An advisor builds a student's schedule and the system checks prerequisites, clashes, seat capacity and credit-hour limits.
- Every request (slot change, mandatory-course removal, extra hours, graduation plan, exit exam) has an owner, a status and a visible history.
- The coordinator sees where every student is stuck and who has to act next.

It was built for the Advanced Computer Lab course (Sprint 1 and Sprint 2) at the GUC.

## Build Status

The project builds and runs, and the automated tests pass against an in-memory database. It is not perfect. These are the known issues and limits:

- **Frontend has no automated tests.** The UI was checked with `vite build` and by hand, using the manual test cases in [`docs/Sprint2_Manual_Test_Cases.md`](docs/Sprint2_Manual_Test_Cases.md). Some recent layout changes were not checked in every browser or at every screen size.
- **Some features need outside keys and cannot run on a fresh clone:** Google Calendar sync, the Paymob card gateway (paying and retrying), and e-mail sending (probation warnings and deadline reminders). Without their credentials they report a clear error and the rest of the app keeps working.
- **Date filters in the schedule history** need entries from more than one day to be useful with the demo data.
- **Deadlines are date-based.** After the advising or swap deadline of the seeded term passes, those flows answer "closed" until an administrator moves the date in Academic Terms.
- **There is no `backend/.env.example` file yet.** The variables are listed under [Installation](#installation).
- The bundle is large (one JavaScript file over 500 kB) because the app is not code-split.

## Code Style

- **Language:** JavaScript with ES modules (`import` / `export`) in both the backend and the frontend. No TypeScript.
- **Naming:**
  - Variables, functions and object fields use `camelCase` (`getDraftOverview`, `assignedAdvisor`).
  - React components, Mongoose models and their files use `PascalCase` (`PersonCard.jsx`, `SlotChangeRequest.js`).
  - Constants use `UPPER_SNAKE_CASE` (`SLOT_CHANGE_STATUSES`).
  - Backend files end with their role: `xRoutes.js`, `xController.js`, `xService.js`. Tests end with `.test.js`.
  - CSS classes are lower-case with hyphens and a short page prefix (`pw-` pending work, `cc-` choose courses, `sd-` student details).
- **Backend layers:** `routes` (URL and role check) → `controllers` (read the request, send the response) → `services` (the rules) → `models` (Mongoose schemas). Business rules live only in services, so they can be tested without HTTP.
- **Frontend layers:** `pages` (one per route) → `components` (reusable pieces) → `services` (axios calls through the shared `api.js`). State is kept in React hooks; there is no global store.
- **Errors:** the API answers with `{ code, message }` (or `{ error: { code, message } }`) and a matching HTTP status. The frontend shows the message in a toast or an alert box.
- **Comments:** each file starts with a short block comment that says what it is for and which feature it belongs to.
- **Design tokens:** colours, spacing and radii are CSS variables (`--blue`, `--surface`, `--muted`) with a light and a dark theme.

## Screenshots

Images live in [`docs/screenshots/`](docs/screenshots/).

| Screen | Image |
|---|---|
| Login | ![Login](docs/screenshots/01-login.png) |
| Coordinator dashboard | ![Dashboard](docs/screenshots/02-dashboard.png) |
| Choose courses (advisor builds a draft) | ![Choose courses](docs/screenshots/03-choose-courses.png) |
| Build schedule (timetable and slot assignment) | ![Build schedule](docs/screenshots/04-build-schedule.png) |
| Slot-change request (staff response) | ![Slot change](docs/screenshots/05-slot-change-response.png) |
| Extra hours (student settlement) | ![Extra hours](docs/screenshots/06-extra-hours.png) |
| Pending work (coordinator) | ![Pending work](docs/screenshots/07-pending-work.png) |
| Student directory details | ![Student details](docs/screenshots/08-student-details.png) |

## Tech and Framework Used

| Part | Technology |
|---|---|
| Database | MongoDB (Atlas) with Mongoose 9 |
| Backend | Node.js, Express 5 |
| Frontend | React 18, Vite 6, React Router 7 |
| Authentication | JSON Web Tokens (`jsonwebtoken`) and `bcryptjs` for passwords |
| HTTP client | axios |
| Icons and PDF | lucide-react, jsPDF with jspdf-autotable |
| E-mail | nodemailer |
| Calendar | Google Calendar API (`googleapis`) |
| Payments | Paymob card gateway and an internal wallet |
| Tests | Node's built-in test runner with `mongodb-memory-server` |

## Features

**Sprint 2 features**

- **Course offerings:** the administrator duplicates a term's offerings into another term, with a review of conflicts and different seasons.
- **Whole-schedule swaps for normal students:** submit, list eligible requests, complete, view and withdraw swap requests.
- **Slot-change requests for advising students:** request, view and withdraw a change; staff search, filter, open, compare alternatives, and approve or reject.
- **Advising details and bachelor project:** advising reason, calculated credit-hour allowance, schedule status and bachelor-project eligibility; add the bachelor project with its core and humanities rules.
- **Draft schedules:** create an open draft, select the mandatory courses first, add or remove eligible courses, see the hours summary, save an incomplete draft and continue later.
- **Mandatory-course removal:** advisors request removal with a reason; the coordinator lists, searches, filters, opens, approves or rejects.
- **Building the schedule:** view the slots of a course, assign, change or remove a lecture, tutorial or lab slot, see validation issues, mark Ready for Student Review, process, and reopen with a reason.
- **Extra credit hours:** the advisor requests hours; the coordinator searches, filters, approves or rejects; the student chooses to pay now (wallet or Paymob) or add to the next installment, retries a failed payment, and sees receipts and history; the advisor can withdraw before approval.
- **Financial records:** list, search, filter, open, refund or cancel, and export CSV.
- **Graduation plans and exit exams:** create, update, delete, keep private, and submit plans; the coordinator filters, searches, accepts or rejects; request and decide exit exams; students view their plan and exit-exam status.
- **Calendar, notifications and reminders:** Google Calendar sync, in-app notifications for every role, probation warning e-mail, and advising-deadline reminders.
- **Coordinator dashboard and history:** the pending-work dashboard and the history of processing and reopening, with filter, search and CSV export.

**Academic performance and future success simulator**

- Students can review their automatically retrieved academic snapshot, set a target CGPA, identify struggling courses and describe their concerns. Their request and snapshot are sent to the assigned advisor.
- Advisors can review current and submission-time academic records, semester GPA trends, and historical course outcome indicators. Small samples are explicitly flagged rather than presented as reliable difficulty ratings.
- Advisors can compare at least two what-if scenarios. Projections use the official `User.gpa` baseline and all graded `AcademicRecord` attempt credits; repeated attempts count. The grade scale is the GUC scale in which lower grade-point values are better. Scenarios are estimates, not guarantees.
- Advisors can save and publish versioned improvement plans with a recommended scenario, support actions, and a review date. Students can review the published plan, acknowledge it or request changes, and see course/CGPA progress after new graded results are recorded.
- Students can open both the simulator and their published plan directly from the sidebar; advisors have a dedicated request inbox and review page. Coordinators have a read-only overview of all requests and assigned advisors.

**Interface improvements made in this sprint**

- One light person card for every student on every page, instead of dark banners.
- Short guide links that open a row of small reasons; pressing one shows its explanation.
- Lists are paged, long semester lists are grouped, and View actions are eye icons.
- Unified faded red alerts and faded green and red Approve and Reject buttons.

## Code Examples

**1. Probation rule** (`backend/services/advisingService.js`)

```js
// Probation: GPA 3.70 or above, or already recorded as on probation
export function isOnProbation(student) {
  if (!student) return false;
  if (student.advisingReason === "probation" || student.academicStanding === "Probation") return true;
  return typeof student.gpa === "number" && student.gpa >= PROBATION_GPA;
}
```

**2. Credit-hour allowance by semester, reduced by 25% on probation** (`backend/services/advisingService.js`)

```js
export function calculateCreditHourAllowance(student) {
  const semester = student.currentSemester || 1;
  const standardHours = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
  const onProbation = isOnProbation(student);
  const allowedHours = onProbation ? Math.ceil(standardHours * 0.75) : standardHours;

  return {
    standardHours,
    onProbation,
    reductionHours: standardHours - allowedHours,
    allowedHours,
    canRequestIncrease: !onProbation,
  };
}
```

**3. Who may look at a student's schedule** (`backend/utils/scheduleVisibility.js`)

```js
export function canAccessStudent(viewer, student) {
  if (!viewer || !student || student.role !== "student") {
    return false;
  }

  if (viewer.role === "student") {
    return isSameUser(viewer, student);
  }

  if (viewer.role === "advisor" && viewer.inAdvisingSystem !== true) {
    return false;
  }

  return STAFF_STUDENT_TYPES[viewer.role]?.includes(student.studentType) ?? false;
}
```

**4. When a failed card payment may be retried** (`backend/services/extraHoursGatewayPaymentService.js`)

```js
export function isExtraHoursGatewayRetryEligible(request) {
  if (!request) return false;
  if (request.decision != null && request.decision !== "approved") return false;
  if (request.settlementOption !== "payNow") return false;
  if (request.settlementStatus !== "failed") return false;
  return retryEligibilityError(request) == null;
}
```

**5. Restricting a route to roles** (`backend/middleware/requireRole.js`)

```js
export default function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "You need to log in first." } });
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have access to this page." } });
    }

    next();
  };
}

// router.get("/", requireRole("coordinator"), showPendingWork);
```

**6. Loading an advising student, and hiding other advisors' students** (`backend/services/advisingSlotService.js`)

```js
export async function loadStudent(user, studentId) {
  if (!STUDENT_ID.test(String(studentId))) {
    throw new AdvisingSlotError(400, "INVALID_STUDENT_ID", "The student ID is not valid.");
  }

  const student = await User.findOne({ studentId, role: "student", studentType: "advising" })
    .select("fullName studentId assignedAdvisor")
    .lean();

  const allowed = student && (user.role === "coordinator" || String(student.assignedAdvisor ?? "") === String(user._id));

  // Someone else's student looks exactly like a student who does not exist
  if (!allowed) {
    throw new AdvisingSlotError(404, "STUDENT_NOT_FOUND", "That advising student could not be found.");
  }

  return student;
}
```

**7. Paging any list in React** (`frontend/src/components/Pager.jsx`)

```jsx
export function usePaged(items, pageSize = PAGE_SIZE, resetKey = "") {
  const [page, setPage] = useState(0);

  useEffect(() => { setPage(0); }, [resetKey]);

  const pageCount = Math.max(Math.ceil(items.length / pageSize), 1);
  const current = Math.min(page, pageCount - 1);
  const rows = items.slice(current * pageSize, current * pageSize + pageSize);

  return { page: current, setPage, rows, pageCount, pageSize, total: items.length };
}
```

## Installation

**Prerequisites:** Node.js (LTS), Git, and a MongoDB database (a MongoDB Atlas connection string).

1. Clone the repository:
   ```bash
   git clone https://github.com/Advanced-Computer-Lab-2026/ACL_team.git
   cd ACL_team
   ```
2. Install the backend:
   ```bash
   cd backend
   npm install
   ```
3. Create `backend/.env`:
   ```env
   MONGO_URI=<your MongoDB connection string>
   JWT_SECRET=<a long random string>
   JWT_EXPIRES_IN=1d
   PORT=5000
   FRONTEND_URL=http://localhost:5173

   # Optional: only the feature named next to it needs them
   SMTP_HOST=
   SMTP_PORT=
   SMTP_USER=
   SMTP_PASS=
   EMAIL_FROM=
   GOOGLE_CLIENT_ID=
   GOOGLE_CLIENT_SECRET=
   GOOGLE_REDIRECT_URI=
   PAYMOB_SECRET_KEY=
   PAYMOB_PUBLIC_KEY=
   PAYMOB_HMAC_SECRET=
   PAYMOB_CARD_INTEGRATION_ID=
   PAYMOB_NOTIFICATION_URL=   # public URL (e.g. ngrok) ending in /api/payments/paymob/callback
   PAYMOB_REDIRECTION_URL=
   PAYMOB_BILLING_PHONE=
   FRONTEND_URL=http://localhost:5190
   ```
4. Install the frontend:
   ```bash
   cd ../frontend
   npm install
   ```
5. Run both servers in two terminals:
   ```bash
   # Terminal 1
   cd backend
   npm run dev      # http://localhost:5000

   # Terminal 2
   cd frontend
   npm run dev      # http://localhost:5173
   ```
6. Open http://localhost:5173. The frontend calls `/api/...`, and Vite forwards it to port 5000.

**Demo data (optional).** On an empty database only, `npm run seed` in `backend` fills it with evaluation data. Never run a seed script on a database that already holds data you want to keep.

**Production build of the frontend:** `npm run build` in `frontend`.

## API References

Every route below starts with `/api` and, except login, needs the header `Authorization: Bearer <token>`. A missing or expired token answers 401. A wrong role answers 403.

| Method | Route | Who | What it does |
|---|---|---|---|
| POST | `/auth/login` | everyone | Log in with e-mail and password; returns a token |
| GET | `/auth/me` | any signed-in user | The current user |
| GET | `/pending-work` | coordinator | Where every student is stuck and who acts next |
| GET | `/schedule-history` | coordinator, administrator | History of processing and reopening, with filters |
| GET | `/schedule-history/export` | coordinator, administrator | The same history as CSV |
| POST | `/drafts/students/:studentId` | advisor, coordinator | Create an open draft schedule |
| POST | `/drafts/students/:studentId/courses` | advisor, coordinator | Add an eligible course to a draft |
| GET | `/drafts/students/:studentId/validation` | advisor, coordinator | List the issues that block processing |
| GET | `/advising-schedules/students/:studentId` | advisor, coordinator | The student's chosen courses and assigned groups |
| POST | `/advising-schedules/students/:studentId/courses/:courseId/slots` | advisor, coordinator | Assign a lecture, tutorial or lab group |
| POST | `/slot-change-requests` | advising student | Request a slot change |
| GET | `/slot-change-requests/staff` | advisor, coordinator | List requests (search and filters) |
| POST | `/slot-change-requests/:id/resolve` | advisor, coordinator | Approve (with a new slot) or reject |
| POST | `/swap-requests` | normal student | Submit a whole-schedule swap |
| POST | `/swap-requests/:id/complete` | normal student | Complete a swap with another student |
| GET | `/me/wallet` | advising student | Wallet balance and transactions |
| GET | `/extra-hours/financial-records` | coordinator, administrator | List financial records |
| GET | `/extra-hours/financial-records/export` | coordinator, administrator | Export the records as CSV |
| POST | `/graduation-plans/advisor` | advisor | Create a graduation plan |
| POST | `/graduation-plans/coordinator/:id/decision` | coordinator | Accept or reject a submitted plan |
| POST | `/exit-exams/advisor` | advisor | Request an exit exam |
| GET | `/notifications` | any signed-in user | The user's notifications |
| PATCH | `/notifications/:id/read` | any signed-in user | Mark one notification as read |
| GET | `/calendar/status` | student | Whether Google Calendar is connected |
| POST | `/calendar/sync` | student | Add the schedule to Google Calendar |

Example (login):

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "coordinator@guc.edu.eg", "password": "<password>" }
```

The full list of routers is mounted in [`backend/server.js`](backend/server.js).

## Tests

**Automated (backend):** more than 700 test cases in `backend/tests/` (60+ files), run with Node's built-in test runner. They use `mongodb-memory-server`, so they never touch a real database.

```bash
cd backend
npm test
```

Examples of what is covered:

| File | Example test |
|---|---|
| `pendingWork.test.js` | only coordinators may open it |
| `slotChangeRequests.test.js` | only advising students may use it |
| `scheduleTemplates.test.js` | a template rejects overlapping slots |
| `extraHoursReversal.test.js` | a wallet payment is refunded once and the original debit stays |
| `draftSchedule.test.js` | only one schedule per student per term |

**Manual:** [`docs/Sprint2_Manual_Test_Cases.md`](docs/Sprint2_Manual_Test_Cases.md) lists a test for every Sprint 2 feature with the account to use and the result to expect. [`SPRINT2_TEST_PLAN.md`](SPRINT2_TEST_PLAN.md) shows which data is in the evaluation database. API calls can also be tried in Postman by logging in first and sending the returned token as a Bearer token.

**Frontend:** `npm run build` in `frontend` checks that every page compiles.

## Contribute

**How to contribute**

1. Fork the repository or create a branch from the latest `main`: `git checkout -b feature/<feature-name>`.
2. Run the project (see below) and log in as the stakeholder your change affects.
3. Make a small, focused change and commit it with a clear message.
4. Run `npm test` in `backend` and `npm run build` in `frontend` before pushing.
5. Push the branch and open a Pull Request into `main`. Describe what changed and how you checked it.
6. A maintainer reviews it. Do not force push or rebase shared branches.
7. Never commit `.env` files, passwords or tokens, and never run the seed scripts on a database that holds data you want to keep.

**Run the project**

Start the backend and the frontend, each in its own terminal, with `npm run dev`:

```bash
# Terminal 1: backend, http://localhost:5000
cd backend
npm run dev

# Terminal 2: frontend, http://localhost:5173
cd frontend
npm run dev
```

Open http://localhost:5173 and log in as the stakeholder you need to test:

| Stakeholder | Example login | What they can do |
|---|---|---|
| Administrator | `admin@guc.edu.eg` | Course offerings, academic terms, account status, financial records |
| Coordinator | `coordinator@guc.edu.eg` | Student directory, pending work, schedule templates, approvals, graduation plans |
| Advisor | `sara.ahmed@guc.edu.eg` | Build schedules, request extra hours or mandatory-course removal, graduation plans |
| Advising student | `salma.adel@student.guc.edu.eg` | Own schedule, slot changes, extra hours, wallet |
| Normal student | any `firstname.lastname@student.guc.edu.eg` of a normal student | Own schedule and whole-schedule swaps |

The password for the demo accounts is set when the database is seeded (see [`docs/Sprint2_Manual_Test_Cases.md`](docs/Sprint2_Manual_Test_Cases.md) for the accounts and data).

Bugs and ideas can be reported as GitHub issues with the steps to repeat them.

## Credits

Sources used for help while building the project:

- [React documentation](https://react.dev), [Vite documentation](https://vite.dev/guide/), [React Router documentation](https://reactrouter.com)
- [Express documentation](https://expressjs.com), [Mongoose documentation](https://mongoosejs.com/docs/), [MongoDB Atlas documentation](https://www.mongodb.com/docs/atlas/)
- [Node.js test runner documentation](https://nodejs.org/api/test.html) and [mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server) for the tests
- [Google Calendar API documentation](https://developers.google.com/calendar/api/guides/overview) for the calendar sync
- [Paymob developer documentation](https://docs.paymob.com) for the card payment flow
- [nodemailer documentation](https://nodemailer.com/about/) for the e-mails
- [lucide icons](https://lucide.dev) and [jsPDF](https://github.com/parallax/jsPDF)
- The course material and lab sessions of Advanced Computer Lab (CSEN704 / DMET706), German University in Cairo
- Claude, an AI assistant by Anthropic, was used for coding help and code review

## License

This project is licensed under the [MIT License](LICENSE). It was written for coursework, and the GUC course data in it is used for education only.
