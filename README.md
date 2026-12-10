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

TrailTracker uses React as the frontend, Parcel as the bundler, and Supabase with PostGIS as the backend and database. GR5 and European long-distance paths E1-E12 are synchronized from Waymarked Trails and available on the interactive map.

Activity imports accept a Strava ZIP archive or an individual GPX, FIT, or TCX file. Files are parsed in the browser; walking and hiking summaries and available track geometry are saved to the signed-in user's private `user_activities` table. The original GPS geometry is retained, while a simplified copy is used for faster map rendering. Apply the migrations with `supabase db push` before importing.

Trail progress measures activity-track distance within the selected matching radius of each current route geometry. Choose 250 m, 500 m, 1 km, or 2 km in Settings; the selected radius is used on the map, Routes page, and dashboard. Preferences are saved in the browser. Light mode is the default color scheme, and light and dark remain selectable in Settings.

Trail progress is calculated once per activity in the database and cached for all four matching radii. New or updated GPS tracks are queued for background processing; the dashboard, map summary, and Routes page read the cached aggregates instead of recalculating the complete history. When a current route geometry changes, cached progress is rebuilt in the background. The map still loads activity tracks to draw them.

## Route synchronization

The `sync-gr-routes` Supabase Edge Function imports route geometry from Waymarked Trails for the registered OSM relations. It creates a new route version only when the geometry changes. Each version stores one full GeoJSON geometry and a simplified map geometry with its distance, rather than individual route segments. The map caches this mostly static route data in the browser for one hour. Monthly checks for E1–E12 and GR5 are staggered across days 1–13 at 03:00 UTC by migrations in `supabase/migrations`.

The function requires the `SYNC_SECRET` Edge Function secret. The same value is stored in Supabase Vault as `trailtracker_sync_secret` for the scheduled jobs. Keep both values in sync when rotating the secret, and never commit either value.

## Route administration

Apply the migrations and deploy the updated Edge Function:

```powershell
supabase db push
supabase functions deploy sync-gr-routes
```

Then add your signed-in Supabase user as an administrator in the Supabase SQL editor:

```sql
INSERT INTO public.route_admins (user_id)
SELECT id FROM auth.users WHERE email = 'you@example.com'
ON CONFLICT (user_id) DO NOTHING;
```

The `route_admins` table is not exposed to browser clients. The `sync-gr-routes` Edge Function checks the authenticated user against this table before allowing route registration, renaming, or manual synchronization. Open **Routebeheer** in the app, enter a route name and OSM relation ID, and submit to import it from Waymarked Trails. Use the pencil icon beside a route name to rename it; the new name is saved to the database without changing the route slug or geometry. New routes are immediately available in the route library and map; use the route's **Synchroniseren** action to refresh its geometry later.
