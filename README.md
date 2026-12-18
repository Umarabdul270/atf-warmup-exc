# Daylist

A responsive, private to-do workspace. Sign up with an email and password, create named lists, and add, edit, complete, reopen, or delete tasks. Lists show open task counts and support All, Open, and Done filters.

## Run locally

Requires Node.js 22 and npm. From the repository root:

```sh
npm ci
npm start
```

Open <http://localhost:3000>. The server creates `daylist.db` automatically. Data persists between restarts. Run `npm test` for an isolated API integration test covering account validation, session reuse, independent sign-ins, list and task changes, cross-account authorization, and logout. GitHub Actions runs it on pushes and pull requests.

## Production setup (Vercel + Turso)

The app uses Express, plain HTML/CSS/JavaScript, and libSQL. The Vercel project `atf-warmup-daylist` was created, but production is not configured or verified yet. Vercel functions cannot persist a local database file.

1. Create a dedicated Turso database. In the Vercel project, add `DATABASE_URL` (`libsql://…`) and `DATABASE_AUTH_TOKEN` to **Production**. Enter the token as a sensitive variable; do not commit it.
2. Deploy the implementation branch to Production using the Express preset and Node.js 22. Tables are created on the first request. Make the production domain publicly accessible to signed-out visitors, without disabling protection on unrelated environments.
3. Verify signup, refresh, list and task changes, and login from another browser on the HTTPS domain. Keep the database and deployment active through judging.
4. Set `APP_URL` to the verified HTTPS URL and set `DEMO_EMAIL` and `DEMO_PASSWORD` in your shell via a secure input method. Run `npm run seed` once to create a regular account with two open tasks and one completed task. Share its credentials separately with judges. Use a dedicated password and no personal information; judges share the same editable data.

## Security and scope

Passwords are salted and hashed with scrypt. Sessions expire after seven days and are stored as hashed tokens; logout revokes the active session. Production cookies are secure, HTTP-only and SameSite Strict. Mutations require JSON and reject mismatched browser origins. Queries use bound parameters and scope every list and item operation to the signed-in user. Authentication attempts are throttled. Local development uses HTTP; production HTTPS is terminated by Vercel.

No email verification, password reset, or real-time synchronization between open tabs. Refresh to see changes from another device. The production database and public URL are still outstanding.
