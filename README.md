# Learning Management System

A full-stack LMS built with **Next.js** (frontend) and **NestJS** (backend) in an [Nx](https://nx.dev) monorepo.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16, React 19, Tailwind CSS |
| Backend | NestJS 11, Mongoose, Passport JWT |
| Database | MongoDB (local or Atlas) |
| Monorepo | Nx 22 |

---

## Prerequisites

- [Node.js](https://nodejs.org) v18 or later
- [npm](https://www.npmjs.com) v9 or later
- [MongoDB](https://www.mongodb.com) — local instance **or** a [MongoDB Atlas](https://cloud.mongodb.com) connection string

---

## Getting Started

### 1. Clone the repository

```bash
git clone <repository-url>
cd Learning-Management-System
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

**Option A — Automated setup (Windows PowerShell)**

```powershell
npm run setup
```

This creates `apps/backend/.env` and `apps/frontend/.env.local` with default local values and creates the `uploads/` directory.

**Option B — Manual setup**

Create `apps/backend/.env`:

```env
MONGODB_URI=mongodb://localhost:27017/lms
JWT_SECRET=lms-super-secret-key-change-in-production
ADMIN_EMAIL=admin@lms.com
ADMIN_PASSWORD=Admin@123
FRONTEND_URL=http://localhost:3000
PORT=3001

# Optional — SMTP config for OTP emails
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=noreply@edunova.com
```

Create `apps/frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:3001/api
```

> **MongoDB Atlas:** Replace `MONGODB_URI` with your Atlas connection string.

### 4. Start MongoDB (local only)

If you're using a local MongoDB instance, start it before running the app:

```bash
mongod --dbpath C:\data\db
```

Skip this step if using MongoDB Atlas.

### 5. Run the development servers

Open **two terminals** and run each command in a separate one:

**Terminal 1 — Backend** (http://localhost:3001)

```bash
npm run dev:backend
```

**Terminal 2 — Frontend** (http://localhost:3000)

```bash
npm run dev:frontend
```

---

## URLs

| Service | URL |
|---------|-----|
| Frontend | http://localhost:3000 |
| Backend API | http://localhost:3001/api |

---

## Admin Sign-in

Admins sign in at `/admin/login`.

**Local development (no Cognito):** leave `COGNITO_USER_POOL_ID` empty. An admin is seeded on first start from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `apps/backend/.env`.

**Production (Amazon Cognito):**

1. In Amazon Cognito, create a user pool with **email** as a sign-in option.
2. Create an app client with **no client secret** and the **ALLOW_USER_PASSWORD_AUTH** auth flow enabled.
3. Create a group named `admin` (or set `COGNITO_ADMIN_GROUP`).
4. Create each admin user with **Mark email address as verified** ticked, and add them to the group. They set their own password on first sign-in.
5. Optional: enable MFA (authenticator app, email or SMS) in the pool. The admin sign-in page handles the code step.
6. Set `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` in `apps/backend/.env` and restart the backend.

With Cognito enabled, admin accounts can no longer use the student password login or password reset, and no admin is seeded. An existing admin account with the same email is linked on first Cognito sign-in.

---

## Live Classes with Microsoft Teams

Admins add live classes under **Admin → Classes → Media → Live**. Each one needs a join link, a Teams embed code, or both.

- **Join link** (Teams, Zoom, etc.): opens in a new tab.
- **Teams embed code**: students watch on the class page. Only **town halls** can be embedded; Teams blocks webinars and normal meetings from being framed.

To get the embed code:

1. In the Teams calendar, create a **Town hall**, set event access to **Public**, and publish it.
2. Open it and choose **Manage event → Share event → Video embed HTML → Copy**.
3. Paste it into the embed code field. When a class has an embed code, students only see the player, not the join link.

A public town hall can be opened by anyone who has its link. The API only sends live class and recording links to enrolled students and admins, but it cannot stop a student from sharing one.

---

## Build for Production

```bash
# Build backend
npm run build:backend

# Build frontend
npm run build:frontend
```

---

## Project Structure

```
Learning-Management-System/
├── apps/
│   ├── frontend/        # Next.js app
│   └── backend/         # NestJS API
├── uploads/             # Uploaded media files
├── setup.ps1            # Windows environment setup script
└── package.json
```
