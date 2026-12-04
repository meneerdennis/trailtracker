# TrailTracker

Personal dashboard for comparing your walking history with European long-distance trails.

## Requirements

- Node.js 22 LTS (or a compatible current LTS)
- npm

## Local development

```powershell
npm install
Copy-Item .env.example .env
npm start
```

Open the local URL Parcel prints in the terminal.

## Supabase setup

1. Create a Supabase project at [supabase.com](https://supabase.com/).
2. Enable the PostGIS extension in your database.
3. Copy the project URL and publishable key into `.env` using the `PARCEL_PUBLIC_SUPABASE_URL` and `PARCEL_PUBLIC_SUPABASE_PUBLISHABLE_KEY` variable names from `.env.example`.
4. Never put the Supabase service role key in this frontend project.

## GitHub Pages deployment

1. Create a GitHub repository and push this project to its `main` branch.
2. In repository Settings → Secrets and variables → Actions, create these repository secrets:
   - `PARCEL_PUBLIC_SUPABASE_URL`
   - `PARCEL_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. In repository Settings → Pages, select **GitHub Actions** as the build and deployment source.
4. Push to `main` (or run the workflow manually from the Actions tab); the workflow builds and deploys `dist`.

The build uses a relative public URL (`./`), and the app uses hash-based routes so it works under a GitHub project path and on page refresh.

## Current status

TrailTracker uses React as the frontend, Parcel as the bundler, and Supabase with PostGIS as the backend and database. The GR5 and European long-distance paths E1-E12 are imported and available on the interactive map.

## Route synchronization

The `sync-gr-routes` Supabase Edge Function imports route geometry from Waymarked Trails for the registered OSM relations. It creates a new route version only when the geometry changes. Monthly checks for E1–E12 are staggered across days 1–12 at 03:00 UTC by the migration in `supabase/migrations`.

The function requires the `SYNC_SECRET` Edge Function secret. The same value is stored in Supabase Vault as `trailtracker_sync_secret` for the scheduled jobs. Keep both values in sync when rotating the secret, and never commit either value.
