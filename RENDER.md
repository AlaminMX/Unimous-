# Deploy Unimous on Render

Create a Render Blueprint from the `AlaminMX/Unimous-` repository after merging the Render pull request. To test before merging, create a Node Web Service from the pull request branch and use the build, start, and health-check settings in `render.yaml`. Keep one service instance during verification. The current live chat event stream uses an in-process subscriber list.

Enter the production Supabase project URL and service-role key as `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Enter `ADMIN_PASSWORD`, `ADMIN_JWT_SECRET`, and `UNIMOUS_SALT` in Render's environment settings. Reuse the existing signing secret and salt when serving the same database to preserve signed-token compatibility and stored abuse identifiers. If using a new signing secret, expect previously signed sessions to expire. Browsers store login separately for each hostname. Configure `UNIMOUS_MODERATORS` if using named reviewers and optionally set a Supabase public key in `SUPABASE_ANON_KEY`.

Render runs the React site and Express API on the same address. Render supplies `PORT` and `RENDER_EXTERNAL_URL`. The latter sets the share image origin at build time. The Blueprint uses a free instance for reachability testing, which can sleep when idle.

Before switching public links, open the assigned `onrender.com` URL on the affected network. Confirm `/api/health/db` reports healthy, then try signup, sign-in after refresh, a shared room link, and chat between two separate sessions.
