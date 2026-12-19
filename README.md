# Daylist

A responsive, private to-do workspace. Sign up with an email and password, create named lists, and add, edit, complete, reopen, or delete tasks. Lists show open task counts and support All, Open, and Done filters and a confirmed Clear completed action. Tasks can have due dates, and overdue open tasks are labeled and highlighted. Reorder tasks in the All view by dragging or using the keyboard-accessible move buttons (up to 200 tasks per list). Owners can grant or revoke read-only access to an existing Daylist account by email. Dark mode follows system preferences by default and can be toggled.

## Run locally

Requires Node.js 22 and npm. From the repository root:

```sh
npm ci
npm start
```

Open <http://localhost:3000>. The server creates `daylist.db` automatically. Data persists between restarts. Run `npm test` for an isolated API integration test covering account validation, session reuse, independent sign-ins, list and task changes, cross-account authorization, and logout. Run `npm run test:postgres` to execute the same API suite against an embedded PostgreSQL engine; this checks the production SQL, not the network or Supabase credentials. GitHub Actions runs both suites on pushes and pull requests.

## Production setup (Vercel + Supabase)

The app uses Express, plain HTML/CSS/JavaScript, and PostgreSQL in production (libSQL locally). The Vercel project `atf-warmup-daylist` is linked to the Supabase integration. Vercel functions cannot persist a local database file.

1. Connect a dedicated Supabase database using the Vercel integration. It supplies `POSTGRES_URL` to **Production**. Keep it server-only; never commit it. The app keeps its tables in a non-public schema.
2. Deploy the implementation branch to Production using the Express preset and Node.js 22. Tables are created on the first request. Make the production domain publicly accessible to signed-out visitors, without disabling protection on unrelated environments.
3. Verify signup, refresh, list and task changes, and login from another browser on the HTTPS domain. Keep the database and deployment active through judging.
4. Set `APP_URL` to the verified HTTPS URL and set `DEMO_EMAIL` and `DEMO_PASSWORD` in your shell via a secure input method. Run `npm run seed` once to create a regular account with two open tasks and one completed task. Share its credentials separately with judges. Use a dedicated password and no personal information; judges share the same editable data.

## Security and scope

Passwords are salted and hashed with scrypt. Sessions expire after seven days and are stored as hashed tokens; logout revokes the active session. Production cookies are secure, HTTP-only and SameSite Strict. Mutations require JSON and reject mismatched browser origins. Queries use bound parameters and scope every list and item operation to the signed-in user. Authentication attempts are throttled. Local development uses HTTP; production HTTPS is terminated by Vercel.

No password reset, email verification, or real-time synchronization between open tabs. Refresh to see changes from another device.

### Supabase CA certificate

If production logs show `SELF_SIGNED_CERT_IN_CHAIN`, verify that `POSTGRES_URL` points to your intended Supabase database endpoint (direct or pooler). Obtain the trusted CA certificate or bundle for that exact endpoint from Supabase. In **Vercel → Project → Settings → Environment Variables**, add `POSTGRES_CA_CERT` to **Production** and paste the full PEM, including the `BEGIN CERTIFICATE` and `END CERTIFICATE` lines. Literal `\n` separators are also supported. Do not use the server's leaf certificate or a private key. Redeploy after saving the variable.

If `POSTGRES_CA_CERT` is unset, Node uses its default trust store. If it is set, the supplied bundle is used for PostgreSQL; certificate and hostname verification remain enabled. After redeploying, open the public URL, sign up, create a list and complete a task, then sign in from a separate browser session and confirm the task is still completed.

## Google and GitHub sign-in

Daylist uses Supabase Auth as the OAuth broker and issues its own Daylist session after a successful PKCE exchange. Password sign-in remains available. A social sign-in creates a new Daylist account for a verified email; it does not automatically link to an existing Daylist password account with the same email.

1. In Supabase **Authentication → URL Configuration**, set the Site URL to the public Daylist origin and allow the exact callback `https://atf-warmup-daylist.vercel.app/oauth/callback`. For local testing, also allow `http://localhost:3000/oauth/callback`.
2. In **Authentication → Sign In / Providers**, open Google and GitHub. Copy the Supabase callback URL shown there (normally `https://<project-ref>.supabase.co/auth/v1/callback`). In Google Cloud, create a **Web application** OAuth client and add this URL as an authorized redirect URI. In GitHub **Settings → Developer settings → OAuth Apps**, create an OAuth App and use the same Supabase URL as its authorization callback. Paste each provider's client ID and secret into its respective Supabase provider settings and enable both providers. If Google's consent screen is in testing mode, add your test users or publish the app for judging.
3. In the app environment, set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the Vercel integration's publishable or legacy anon key aliases are accepted) and `APP_URL` to the canonical app origin, for example `https://atf-warmup-daylist.vercel.app`. Do not use a Supabase secret/service-role key. For local testing with Node 22, put these values in `.env` and run `node --env-file=.env server.js`.
4. Redeploy, then test each provider from an incognito window. The automated suites mock provider responses; they do not verify live OAuth credentials or consent screens.
