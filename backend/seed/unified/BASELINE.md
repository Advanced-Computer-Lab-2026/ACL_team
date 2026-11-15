# Unified baseline database

This database is the shared starting point for schedule and advising work. It is created only in an approved database name. The seed never edits `.env` and never writes to `scheduleDB`.

The development password is not in this file. The person running initialization sets `UNIFIED_SEED_PASSWORD` in the shell for that command. Use the password shared with the team outside git. It must be at least 8 characters. Login uses the same password for every seeded account.

## Choose the database

The application reads `MONGO_URI` from the environment that starts the backend. The seed runner does not read `.env`. The shell must export `MONGO_URI` first. The runner then replaces only the database name with the approved target.

- Baseline: `scheduleDB_v2`
- The original application database: `scheduleDB`

Do not point the seed at `scheduleDB`. The command rejects that name before it connects.

## Initialize

Run this once, from `backend`, after the team has agreed to create `scheduleDB_v2` on the shared cluster. A second run refuses to overwrite a database that already has collections.

A fresh init writes the semester-5 subgroup baseline: 195 slots and 11 templates. It is not the migration. Do not run `--init` or `--reset` against the existing shared `scheduleDB_v2`.

## Shared migration

The existing `scheduleDB_v2` is changed by `seed/unified/runSemester5Migration.js`, not by `--init`. `scheduleDB` is refused with no override. `scheduleDB_v2` runs only when the environment value, the flag, and the connected database name all match. Rollback uses a different flag. The migration flag cannot roll the database back, and supplying both flags is refused.

Do not run either command until execution is separately approved and the source baseline has 13 student schedules. An unexpected schedule, including an empty draft, aborts before any change. Export the connection string in the shell that will run the command. Do not print it.

From `backend`:

```bash
set -a && source .env && set +a
SEMESTER5_SHARED_MIGRATION=confirm-scheduleDB_v2 node seed/unified/runSemester5Migration.js --database scheduleDB_v2 --confirm-shared-migration
npm run seed:unified -- --integrity --database scheduleDB_v2
```

Rollback uses a separate approval and a separate flag:

```bash
SEMESTER5_SHARED_MIGRATION=confirm-scheduleDB_v2 node seed/unified/runSemester5Migration.js --database scheduleDB_v2 --rollback --confirm-shared-rollback
```

macOS, from `backend`. The password is typed at the prompt and is not stored in the command:

```bash
cd backend
set -a
source .env
set +a
IFS= read -rs UNIFIED_SEED_PASSWORD
printf '\n'
export UNIFIED_SEED_PASSWORD
npm run seed:unified -- --init --database scheduleDB_v2
unset UNIFIED_SEED_PASSWORD
```

Windows PowerShell, from `backend`:

```powershell
cd backend
Get-Content .env | ForEach-Object {
  if ($_ -match '^\s*MONGO_URI=(.*)$') {
    $env:MONGO_URI = $matches[1].Trim().Trim('"')
  }
}
$secure = Read-Host "Development password" -AsSecureString
$env:UNIFIED_SEED_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringUni(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
)
npm run seed:unified -- --init --database scheduleDB_v2
Remove-Item Env:UNIFIED_SEED_PASSWORD
```

Check the result without writing:

```bash
npm run seed:unified -- --integrity --database scheduleDB_v2
```

A dry run does not connect and does not write:

```bash
npm run seed:unified -- --dry-run --database scheduleDB_v2
```

## Start the applications

Backend, from `backend`:

```bash
npm run dev
```

Frontend, from `frontend`:

```bash
npm run dev
```

After initialization, each person changes only the database name in their local `backend/.env`, from `scheduleDB` to `scheduleDB_v2`. Do not commit `.env`.

`npm run dev` and `npm start` do not run a seed. They start the API and connect to the database named by `MONGO_URI`.

To return to the original application database, change that local database name back to `scheduleDB` and restart the backend. Do not drop either database, and do not run `--reset`.

## Legacy seed scripts

These scripts stay in the repository because other work still depends on them. Each one connects to whatever database `MONGO_URI` names, except `check_latest_template.js`, which opens a local `scheduleDB`. Do not run any of them against `scheduleDB_v2` or `scheduleDB`.

| Command | What it writes |
| --- | --- |
| `npm run seed` | Courses, users, records, terms, offerings, schedules, wallet rows, and notifications |
| `npm run seed:demo` | The base seed plus demo scenarios. `--reset --yes` empties the connected database first |
| `npm run seed:notifications` | Notification documents |
| `npm run seed:financial-records` | Financial-record documents |
| `npm run seed:swap-demo` | Swap requests |
| `npm run seed:slot-change` | Slot-change requests. `--reset` removes requests for the selected student |
| `npm run seed:exit-exam-demo` | Exit-exam request data |
| `npm run fix:term-dates -- --apply` | Academic term dates |
| `node check_latest_template.js` | Reads a local `scheduleDB` |

`npm run seed:unified -- --reset` is not part of the shared rollout.

## Reset

Reset drops every collection in the approved target. It does not run unless confirmation is present.

```bash
npm run seed:unified -- --reset --database scheduleDB_v2 --yes
```

Do not reset while other people are using the database. Initialization will not repair a partial database automatically, and it will not drop a database after a failed run.

## Accounts

Staff:

| Role | Email |
| --- | --- |
| Coordinator | coordinator@guc.edu.eg |
| Administrator | admin@guc.edu.eg |
| Advisor Sara Ahmed | sara.ahmed@guc.edu.eg |
| Advisor Mohamed Hassan | mohamed.hassan@guc.edu.eg |
| Advisor Nadia Ali | nadia.ali@guc.edu.eg |
| Advisor Karim Adel | karim.adel@guc.edu.eg |
| Advisor Dina Samir | dina.samir@guc.edu.eg |

Students to use for the current baseline:

| Person | ID | Use |
| --- | --- | --- |
| Hana Khaled | 64-12355 | Normal CS5 group 1 schedule |
| Omar Farouk | 64-12357 | Normal CS5 group 2 schedule |
| Kareem Zaki | 64-12361 | Normal CS5 group 3 schedule |
| Selim Darwish | 64-12362 | Normal DMET5 group 1 schedule |
| Youssef Samir | 64-12349 | Winter draft, missing CHEMt 102, wallet credit of 5,000 EGP. Advisor: Dina |
| Salma Adel | 64-12350 | Ready for Student Review. Advisor: Sara |
| Omar Mohamed | 64-12347 | Spring draft with mandatory selection and no slots. Advisor: Nadia |
| Kareem Mostafa | 64-12351 | Spring draft of three failed mandatory courses. Advisor: Mohamed |
| Mariam Hassan | 64-12346 | Preferences only. Advisor: Mohamed |
| Ziad Fathy | 64-12356 | No schedule, for manual assignment |
| Mariam Nour | 64-12360 | No schedule, for automatic assignment |
| Nour Ibrahim | 64-12348 | No schedule. The application rejects the 34-hour draft. Advisor: Karim |
| Adam Hany | 64-12353 | Unassigned |
| Farah Tarek | 64-12352 | Inactive |

The other normal students, Mariam Ahmed, Laila Hassan, Yassin Ali, Hania Fathy, and Ramy Nader, also have assigned schedules. Ahmed Ali and Laila Amr have no schedule yet.

## Working at the same time

Use the accounts above instead of resetting the database. Do not assign a student who already has a schedule unless the demonstration needs a move. Youssef's wallet credit is the only wallet row. There are no payment, swap, slot-change, or extra-hours request documents in the baseline.

Normal assignment creates one in-app notification per assigned student. Those notifications are part of the baseline. The seed does not send email: advisor history is written from the approved dates, and the advisor-assignment email is not called.
