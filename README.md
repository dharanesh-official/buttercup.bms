# Buttercup Events - Business Management System

A production-quality Business Management System designed for event organizers and agencies operating with zero paid software infrastructure. Includes a responsive Web Application, an Android Mobile Application, a shared PostgreSQL & Supabase backend with Row Level Security (RLS), and PDF financial reporting.

---

## Architecture Overview

```
Buttercupevents/
├── apps/
│   ├── web/                     # Responsive Web App (Vite, React, TypeScript, Tailwind CSS)
│   └── mobile/                  # Android Mobile App (React Native, Expo, TypeScript)
├── packages/
│   └── shared/                  # Monorepo Core (Types, Zod Validations, Financial Engine)
├── supabase/
│   ├── migrations/              # PostgreSQL Schema & Security Definer Admin RPCs
│   ├── policies/                # Row Level Security (RLS) Policies
│   ├── seed.sql                 # Demonstration Dataset (Artists, Categories, Events)
│   └── create_initial_admin.sql # Script to bootstrap the Initial Admin account
└── README.md
```

---

## 1. Zero-Cost Technology Stack

| Layer | Technology | Free Tier Provision |
| :--- | :--- | :--- |
| **Web Frontend** | React.js, Vite, TypeScript, Tailwind CSS | 100% Free & Open Source |
| **Mobile App** | React Native, Expo (SDK 51), TypeScript | Free native dev & builds |
| **Backend & DB** | Supabase, PostgreSQL 15, Supabase Auth | Free tier (up to 500MB DB, 50k MAU) |
| **Security** | PostgreSQL Row Level Security (RLS) | Native PostgreSQL Engine |
| **Web Hosting** | Cloudflare Pages | Free unlimited requests & bandwidth |
| **Reports** | jsPDF + jspdf-autotable (Client-side) | Free client-side rendering |
| **Charts** | Recharts | Free SVG rendering |
| **Calendar** | React Big Calendar | Synchronized directly with Events table |

---

## 2. Financial Formulas & Business Logic

All monetary values are calculated using `@buttercup/shared/src/calculations`:

$$\text{Service Total Cost} = \text{Cost Price} \times \text{Quantity}$$
$$\text{Service Total Selling} = \text{Selling Price} \times \text{Quantity}$$
$$\text{Service Margin} = \text{Total Selling} - \text{Total Cost}$$
$$\text{Total Actual Expenses} = \sum \text{Service-Linked Actual Expenses} + \sum \text{Custom Expenses}$$
$$\text{Final Event Profit} = \text{Event Budget} - \text{Total Actual Expenses}$$

> **Important Accounting Rule:** Estimated service cost and actual service expense are never subtracted twice. Service selling total is an analytical comparison figure and is not double-counted with the client budget.

---

## 3. Getting Started & Development

### Prerequisites
- **Node.js**: v18.0.0 or later (v20+ recommended)
- **Git**

### Installation

1. Clone or open the repository:
   ```bash
   cd d:\Projects\Buttercupevents
   ```

2. Install and verify the shared core package:
   ```bash
   cd packages\shared
   npm install
   npm run build
   npm test
   ```

---

## 4. Running the Web Application

1. Move to the web application directory:
   ```bash
   cd ..\..\apps\web
   npm install
   ```

2. Start the development server:
   ```bash
   npm run dev
   ```
   Open **[http://localhost:5173](http://localhost:5173)** in your browser.

3. Build for Production:
   ```bash
   npm run build
   npm run preview
   ```

### Quick Login Modes
- **Quick Login as Admin:** Sign in with `admin@buttercupevents.com` for complete access including User Management & Audit Logs.
- **Quick Login as Staff:** Sign in with `staff@buttercupevents.com` for normal operational access (cannot create or delete users).

---

## 5. Running the Android Mobile Application

1. Move to the mobile application directory:
   ```bash
   cd ..\mobile
   npm install --legacy-peer-deps
   ```

2. Start the Expo development server:
   ```bash
   npx expo start --android
   ```

3. Open on Android:
   - **On a physical Android phone:** Download **Expo Go** from Google Play, open your camera, and scan the QR code.
   - **On an Android Emulator:** Press `a` in your terminal to launch the app on your emulator.

---

## 6. Supabase & Database Setup Guide

If you wish to connect your own Supabase cloud database:

1. Create a free account at [supabase.com](https://supabase.com).
2. Create a new project (e.g. `buttercup-events`).
3. In the Supabase Dashboard, go to the **SQL Editor** and run the following files in order:
   - Run [supabase/migrations/20261126000001_initial_schema.sql](file:///d:/Projects/Buttercupevents/supabase/migrations/20261126000001_initial_schema.sql)
   - Run [supabase/policies/rls_policies.sql](file:///d:/Projects/Buttercupevents/supabase/policies/rls_policies.sql)
   - Run [supabase/migrations/20261126000002_admin_functions.sql](file:///d:/Projects/Buttercupevents/supabase/migrations/20261126000002_admin_functions.sql)
   - Run [supabase/seed.sql](file:///d:/Projects/Buttercupevents/supabase/seed.sql)
   - Run [supabase/create_initial_admin.sql](file:///d:/Projects/Buttercupevents/supabase/create_initial_admin.sql)
4. Copy your **Project URL** and **Anon Public Key** from **Project Settings → API**.
5. Update your `.env` files:
   - In `apps/web/.env`:
     ```env
     VITE_SUPABASE_URL=https://your-project.supabase.co
     VITE_SUPABASE_ANON_KEY=your-anon-key
     ```
   - In `apps/mobile/.env`:
     ```env
     EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
     EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
     ```

---

## 7. Cloudflare Pages Deployment (Zero-Cost Hosting)

1. Push this repository to **GitHub**.
2. Log in to [Cloudflare Dashboard](https://dash.cloudflare.com/) and go to **Workers & Pages → Create Application → Pages → Connect to Git**.
3. Select the `Buttercupevents` repository and configure the build settings:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `apps/web`
   - **Build Command:** `npm run build`
   - **Build Output Directory:** `dist`
4. Add Environment Variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Click **Save and Deploy**. Cloudflare will deploy your website to a globally distributed CDN with custom domain support and SSL for free.

---

## 8. Building the Android Standalone APK (Free Expo EAS)

To build a standalone installable `.apk` file for Android without paying for Google Play developer fees:

1. Install EAS CLI globally:
   ```bash
   npm install -g eas-cli
   ```
2. Log in with your free Expo account:
   ```bash
   eas login
   ```
3. Inside `apps/mobile`, configure build:
   ```bash
   cd apps/mobile
   eas build:configure
   ```
4. Build APK for Android:
   ```bash
   eas build -p android --profile preview
   ```
5. When the build completes, download the `.apk` file directly to your phone and install it.

---

## 9. Backup & Data Protection Strategy

Because free tier services must be treated with care, implement a routine manual backup procedure:

### Manual Database Export (pg_dump)
1. Go to Supabase Dashboard → **Project Settings → Database → Connection String (URI)**.
2. Run standard PostgreSQL dump in PowerShell:
   ```powershell
   pg_dump "postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres" -F c -b -v -f "buttercup_backup_$(Get-Date -Format 'yyyy-MM-dd').dump"
   ```

### Restoring from Backup
```powershell
pg_restore -d "postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres" -v "buttercup_backup_YYYY-MM-DD.dump"
```

### In-App Data Export
- Every event includes a **Download PDF Report** button that creates an auditable record of all client details, services, negotiated expenses, and final profits. Keep copies of these PDFs in your archives.

---

## 10. Security Checklist

- [x] **No Service Role Keys Exposed:** Client applications only consume the public `anon` key.
- [x] **PostgreSQL RLS Enforced:** Unauthenticated users cannot read or write data.
- [x] **Server-side User Admin:** User creation and deletion run through `SECURITY DEFINER` RPC functions with strict `is_admin()` checks.
- [x] **Category Validation:** Strict uppercase alphabetic characters (`^[A-Z]+$`) enforced both on frontend with Zod and on PostgreSQL with `CHECK` constraints.
- [x] **Audit Logging:** Administrative actions, logins, and deletions are saved to `public.activity_logs`.
