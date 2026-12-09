# CARTEL Multi-Engineering Ltd — Workforce Portal

A GitHub-ready Node.js web application with Google Sheets as its data store. The supplied CARTEL logo is included at `public/cartel-logo.png`.

## Features
- Separate admin and worker login.
- Worker daily PRESENT/ABSENT submission with required absence reason.
- Server-side duplicate check for one attendance record per worker/date.
- Admin live status dashboard and attendance correction audit log.
- Daily payroll calculation from attendance at RWF 7,000 (Technician) and RWF 3,500 (Helper).
- CSV attendance export.
- Password hashing, JWT sessions, login rate limiting, and first-login password change.

## Deploy to Render, Railway, or another Node host
1. Create a private GitHub repository and upload the contents of this ZIP.
2. Create a Google Cloud service account and enable the Google Sheets API.
3. Share the target Google Sheet with the service account email as **Editor**. Do not make the sheet public.
4. In your hosting provider, create a Node web service from the repository. Build command: `npm install`; start command: `npm start`.
5. Set environment variables:
   - `JWT_SECRET`: a long random secret (at least 32 random characters).
   - `GOOGLE_SHEET_ID`: `1tdn4nee8o13DRhl9R48En9p7eGP5zH4zUhIt3iEs6Ag`
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: entire service-account JSON on one line.
   - `INITIAL_PASSWORD`: `Admin2026` (optional; used only when creating missing users).
6. Deploy. On startup, the app creates the required worksheets and seeds any missing accounts.
7. Open your service URL and log in. All initial users must change their password.

## Initial accounts
- Admin: `admin` / `Admin2026`
- Technician: `aimable` / `Admin2026`
- Helper: `shema` / `Admin2026`

## Google Sheets tabs created
`WORKERS_ATTENDANCE`, `PAYROLL`, `REMINDER_LOG`, `AUDIT_LOG`, `USERS`.

## Important limitations / before production
- The reminder log worksheet is prepared, but automated WhatsApp/email delivery and scheduling are not implemented in this build.
- The PAYROLL worksheet is created with headers; live payroll totals are currently calculated in the dashboard from attendance records rather than written as monthly summary rows.
- CSV export is provided; PDF export is not included yet.
- This is a practical starter, not a security audit. Have the deployment and access model reviewed before handling sensitive employee records. Use a private repository, keep `.env` out of GitHub, restrict Google Sheet access, and rotate the initial shared passwords immediately.
- Google Sheets does not provide a transactional unique constraint. The app performs a read-before-append check; for a larger workforce or strict concurrency guarantees, use a transactional database such as PostgreSQL.

## Run locally
`cp .env.example .env`, fill in the credentials, then run `npm install && npm start`.
