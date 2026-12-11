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

You can run them one at a time in the Supabase SQL Editor or apply them with the Supabase CLI. Run all eight before connecting the new backend. The files create the schema and access rules. Recovering existing accounts and chats requires a separate restore.

If you restored the full Unimous schema from a backup, inspect the restored schema first and apply `004_moderation_and_purge.sql` and then `005_message_reactions.sql` as follow-up patches. The October 14 backup already has the base tables and triggers. It contains 15 Auth users without matching application profiles. Reconcile those rows before reopening sign-in so restored accounts can be managed consistently. On a project with migration history under the original filenames, use the migrations already recorded there and reconcile migration history before using the renamed files with the CLI.

For an existing installation with `001` through `004` applied, apply `005_message_reactions.sql` before deploying the chat update. Apply `006_room_cross_check.sql` to existing databases before deploying Cross-check.

Configure the new Supabase URL and browser key in Vercel, keep the service-role key server-side, and set `ADMIN_JWT_SECRET` in the target environment before deploying. Verify signup, sign-in, room access, moderation, and permissions in a preview before switching production.

Apply migrations 007 and 008 in order before deploying the sender visibility and active capacity update.
