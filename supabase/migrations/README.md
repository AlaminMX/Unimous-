# Unimous database setup

For an empty Supabase project, run the SQL files in this order:

1. `001_profiles_and_auth.sql`
2. `002_no_verification.sql`
3. `003_rooms_and_chat.sql`
4. `004_moderation_and_purge.sql`
5. `005_message_reactions.sql`
6. `006_room_cross_check.sql`
7. `007_cross_check_sender_visibility.sql`
8. `008_active_room_capacity.sql`
9. `009_moderator_assignment.sql`

You can run them one at a time in the Supabase SQL Editor or apply them with the Supabase CLI. Run all nine before connecting the new backend. The files create the schema and access rules. Recovering existing accounts and chats requires a separate restore.

If you restored the full Unimous schema from a backup, inspect the restored schema first and apply `004_moderation_and_purge.sql` and then `005_message_reactions.sql` as follow-up patches. The October 14 backup already has the base tables and triggers. It contains 15 Auth users without matching application profiles. Reconcile those rows before reopening sign-in so restored accounts can be managed consistently. On a project with migration history under the original filenames, use the migrations already recorded there and reconcile migration history before using the renamed files with the CLI.

For an existing installation with `001` through `004` applied, apply `005_message_reactions.sql` before deploying the chat update. Apply `006_room_cross_check.sql` to existing databases before deploying Cross-check.

Configure the new Supabase URL and browser key in Vercel, keep the service-role key server-side, and set `ADMIN_JWT_SECRET` in the target environment before deploying. Verify signup, sign-in, room access, moderation, and permissions in a preview before switching production.

Apply migrations 007 and 008 in order before deploying the sender visibility and active capacity update.

## Moderation rollout

Apply `009_moderator_assignment.sql` before enabling the named roster. Provision a separate confirmed Supabase Auth user with an active Unimous profile for each reviewer. Set the server-only `UNIMOUS_MODERATORS` environment variable to a JSON array with each account's Auth UUID and display name. Redeploy after changing the roster. Reviewers sign in through Admin sign-in using their own email and password. Removing a reviewer from the deployed roster revokes their access. Use the single server-side `ADMIN_PASSWORD` to sign in as super admin with the email field blank. Named moderators use their own account passwords. Remove the obsolete `MODERATOR_PASSWORD` environment variable after deploying this update.

In a staging deployment, join a disposable Cross-check room as a guest and report another participant’s visible message, and submit a separate pending message for the creator to report. Assign the report to reviewer A, then have reviewer B open the evidence with a reason and resolve it. Check the Audit tab for the named actors and confirm that a guest or ordinary account cannot retrieve the evidence. Repeat in parallel with multiple reviewers and reports. For production, repeat the drill with test accounts and disposable content.

Room expiry and permanent purge are separate. The repository provides a manual super-admin purge and has no configured recurring purge job. In the target Supabase project, inspect any externally configured jobs and their recent runs before advertising a purge cadence. A disposable staging database can be used to verify that running the purge removes eligible message evidence without removing the report and audit records. Confirm the retention policy before scheduling this destructive operation.
