# Nexus Creative CRM

Internal CRM for Nexus Creative (Digital Solutions, Network Infrastructure, Nexus Billing).

---

## 🏗️ Production Architecture

| Component | Platform | URL / Host | Stack |
| :--- | :--- | :--- | :--- |
| **Frontend** | **Vercel** | `https://crm.nexuscreative.site` | React + Vite + TypeScript |
| **Backend API** | **Render** | `https://nexus-crm-api.onrender.com` | Node.js + Express + TypeScript |
| **Database** | **Supabase** | Managed PostgreSQL (SSL) | PostgreSQL + Prisma ORM |

---

## 🚀 Deployment Guide

### 1. Database: Supabase PostgreSQL
1. Create a project at [supabase.com](https://supabase.com).
2. Go to **Project Settings** -> **Database**.
3. Under **Connection string**:
   - Select **URI** and mode **Transaction** (port `6543`) for `DATABASE_URL` (with `?pgbouncer=true`).
   - Select mode **Session** or Direct (port `5432`) for `DIRECT_URL` (used for Prisma migrations).
4. Run initial migrations from your machine or Render build:
   ```bash
   cd server
   npx prisma migrate deploy
   ```

---

### 2. Backend API: Render Web Service
1. Create a new **Web Service** on [render.com](https://render.com) pointing to your Git repository.
2. Configure settings:
   - **Root Directory**: `server`
   - **Environment**: `Node`
   - **Build Command**: `npm install && npx prisma generate && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/health`
3. Add Environment Variables:
   - `DATABASE_URL`: *(Your Supabase transaction pooler URL)*
   - `DIRECT_URL`: *(Your Supabase session/direct URL)*
   - `JWT_SECRET`: *(A long, secure random string)*
   - `CLIENT_ORIGIN`: `https://crm.nexuscreative.site,http://localhost:5173`
   - `ALLOW_OWNER_SETUP`: `true` *(set to `false` immediately after first setup)*

---

### 3. Frontend: Vercel
1. Import your Git repository into [vercel.com](https://vercel.com).
2. Configure settings:
   - **Root Directory**: `client`
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add Environment Variable:
   - `VITE_API_URL`: `https://nexus-crm-api.onrender.com/api/v1`
4. Custom Domain:
   - In Vercel Project Settings -> **Domains**, add `crm.nexuscreative.site`.
   - Add the CNAME record in your DNS provider pointing `crm` to `cname.vercel-dns.com`.

---

### 4. First-Time Owner Bootstrap
Once the backend is live:
1. Send a POST request to:
   ```http
   POST https://nexus-crm-api.onrender.com/api/v1/auth/setup-owner
   Content-Type: application/json

   {
     "name": "Haridass R",
     "email": "owner@nexuscreative.in",
     "password": "YourStrongPassword123"
     }
   ```
2. In Render dashboard, set `ALLOW_OWNER_SETUP="false"` and re-deploy.
3. Open `https://crm.nexuscreative.site` and sign in with your credentials.

---

## 💻 Local Development

```bash
# Backend
cd server
cp .env.example .env
npm install
npx prisma generate
npm run dev

# Frontend (in another terminal)
cd client
cp .env.example .env
npm install
npm run dev
```
