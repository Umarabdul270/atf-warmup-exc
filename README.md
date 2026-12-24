# Daylist

A responsive, private to-do workspace. Sign up with an email, password, and unique username; create named lists, and add, edit, complete, reopen, or delete tasks. Lists show open task counts and support All, Open, and Done filters and a confirmed Clear completed action. Tasks can have due dates, and overdue open tasks are labeled and highlighted. Reorder tasks in the All view by dragging or using the keyboard-accessible move buttons (up to 200 tasks per list). Owners can grant or revoke read-only access to an existing Daylist account by email. Dark mode follows system preferences by default and can be toggled.

The workspace displays your username, not your email. Usernames are case-insensitive and stored in lowercase, with 3–24 letters, digits, or underscores. Existing and social accounts choose a username from the workspace onboarding prompt. Email is still used for password login and sharing invitations.

## Run locally

Requires Node.js 22 and npm. From the repository root:

```sh
git clone https://github.com/Umarabdul270/atf-warmup-exc.git
cd atf-warmup-exc
# If deploying from a feature branch, check out the branch that contains these features.
npm ci
npm start
```

Open <http://localhost:3000>. The server creates `daylist.db` automatically. No third-party account or credentials are needed for local email/password sign-in. For optional integrations, copy `.env.example` to `.env`, fill only the settings you need, and run `node --env-file=.env server.js`. Data persists between restarts. Run `npm test` for an isolated API integration test covering account validation, session reuse, independent sign-ins, list and task changes, cross-account authorization, and logout. Run `npm run test:postgres` to execute the same API suite against an embedded PostgreSQL engine; this checks the production SQL, not the network or Supabase credentials. GitHub Actions runs both suites on pushes and pull requests.

## Production setup (Vercel + Supabase)

The app uses Express, plain HTML/CSS/JavaScript, and PostgreSQL in production (libSQL locally). The Vercel project `atf-warmup-daylist` is linked to the Supabase integration. Vercel functions cannot persist a local database file.

1. Create a Supabase project and import your GitHub repository or fork as a new Vercel project. Connect Supabase using the Vercel integration, or set the pooled PostgreSQL connection string as `POSTGRES_URL` in **Production**. Keep it server-only; never commit it. The app creates its tables in the non-public `daylist_private` schema. See the CA section below if Node cannot validate the database certificate.
2. Set the production branch to one containing this code, use the Express preset and Node.js 22, and deploy. The first database-backed request also adds missing columns for existing installs. If using OAuth, configure your own production origin and provider callbacks as described below. Make the production domain publicly accessible to signed-out visitors, without disabling protection on unrelated environments.
3. Verify signup, refresh, list and task changes, and login from another browser on the HTTPS domain. Keep the database and deployment active through judging.
4. Set `APP_URL` to the verified HTTPS URL and set `DEMO_EMAIL` and `DEMO_PASSWORD` (and optionally `DEMO_USERNAME`, which defaults to `daylist_demo`) in your shell via a secure input method. Run `npm run seed` once to create a regular account with two open tasks and one completed task. Share its credentials separately with judges. Use a dedicated password and no personal information; judges share the same editable data.

## Security and scope

Passwords are salted and hashed with scrypt. Sessions expire after seven days and are stored as hashed tokens; logout revokes the active session. Production cookies are secure, HTTP-only and SameSite Strict. Mutations require JSON and reject mismatched browser origins. Queries use bound parameters and scope every list and item operation to the signed-in user. Authentication attempts are throttled. Local development uses HTTP; production HTTPS is terminated by Vercel.

No password reset, email verification, or real-time synchronization between open tabs. Refresh to see changes from another device.

### Supabase CA certificate

If production logs show `SELF_SIGNED_CERT_IN_CHAIN`, verify that `POSTGRES_URL` points to your intended Supabase database endpoint (direct or pooler). Obtain the trusted CA certificate or bundle for that exact endpoint from Supabase. In **Vercel → Project → Settings → Environment Variables**, add `POSTGRES_CA_CERT` to **Production** and paste the full PEM, including the `BEGIN CERTIFICATE` and `END CERTIFICATE` lines. Literal `\n` separators are also supported. Do not use the server's leaf certificate or a private key. Redeploy after saving the variable.

If `POSTGRES_CA_CERT` is unset, Node uses its default trust store. If it is set, the supplied bundle is used for PostgreSQL; certificate and hostname verification remain enabled. After redeploying, open the public URL, sign up, create a list and complete a task, then sign in from a separate browser session and confirm the task is still completed.

## Google and GitHub sign-in

Daylist uses Supabase Auth as the OAuth broker and issues its own Daylist session after a successful PKCE exchange. Password sign-in remains available. A social sign-in creates a new Daylist account for a verified email; it does not automatically link to an existing Daylist password account with the same email.

1. In Supabase **Authentication → URL Configuration**, set the Site URL to the public Daylist origin and allow the exact callback `https://<your-production-domain>/oauth/callback` (for this project: `https://atf-warmup-daylist.vercel.app/oauth/callback`). For local testing, also allow `http://localhost:3000/oauth/callback`.
2. In **Authentication → Sign In / Providers**, open Google and GitHub. Copy the Supabase callback URL shown there (normally `https://<project-ref>.supabase.co/auth/v1/callback`). In Google Cloud, create a **Web application** OAuth client and add this URL as an authorized redirect URI. In GitHub **Settings → Developer settings → OAuth Apps**, create an OAuth App and use the same Supabase URL as its authorization callback. Paste each provider's client ID and secret into its respective Supabase provider settings and enable both providers. If Google's consent screen is in testing mode, add your test users or publish the app for judging.
3. In the app environment, set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the Vercel integration's publishable or legacy anon key aliases are accepted) and `APP_URL` to the canonical app origin, for example `https://atf-warmup-daylist.vercel.app`. Do not use a Supabase secret/service-role key. For local testing with Node 22, put these values in `.env` and run `node --env-file=.env server.js`.
4. Redeploy, then test each provider from an incognito window. The automated suites mock provider responses; they do not verify live OAuth credentials or consent screens.

## Due dates and WhatsApp reminders

Set an optional due date when adding or editing a task. The workspace highlights open tasks whose due date is before the user's local calendar date. A WhatsApp digest, if enabled, counts **owned, open tasks due today or earlier** at 09:00 UTC. It sends only a count, not list names or task text. Completed tasks, undated tasks and read-only shared tasks do not count.

WhatsApp is optional and off by default. This version is for a controlled rollout: an operator must enroll each recipient number, then the user must opt in from **Account settings**. Do not add a number without the recipient’s permission. Users can turn reminders off at any time; opting out removes the stored number from Daylist.

### Enable it on a new deployment

1. Create a Meta developer app with WhatsApp Cloud API, connect a WhatsApp Business sender, and obtain the sender’s **Phone Number ID** and a server-side access token authorized to send messages. For a sandbox sender, add the recipient to Meta’s test recipient list too.
2. Create and obtain approval for a WhatsApp message template with **one positional body parameter** for the task count, for example: `Daylist reminder: You have {{1}} open tasks due today or earlier. Open Daylist to review them.` This app supports a text-only body template without extra parameters.
3. In Vercel **Production**, set the variables below, including `WHATSAPP_ENABLED=true`. Copy `vercel.whatsapp.example.json` to `vercel.json` to enable the cron schedule (or merge the `crons` entry into an existing `vercel.json`), then redeploy. The shipping configuration does not schedule any WhatsApp calls. Do not commit `.env` or credentials. The Graph API version must be a currently supported version for your Meta app.

| Variable | Value |
| --- | --- |
| `WHATSAPP_ENABLED` | Set to `true` only after all provider settings are ready. |
| `WHATSAPP_ACCESS_TOKEN` | Meta WhatsApp Cloud API access token; mark sensitive. |
| `WHATSAPP_PHONE_NUMBER_ID` | Numeric sender ID from the WhatsApp API setup page, not the phone number. |
| `WHATSAPP_GRAPH_VERSION` | The Graph API version used by your app, in `vNN.N` format. |
| `WHATSAPP_TEMPLATE_NAME` | Approved template name, e.g. `daylist_due_summary`. |
| `WHATSAPP_TEMPLATE_LANGUAGE` | Exact approved language code, e.g. `en_US`. |
| `WHATSAPP_ALLOWED_RECIPIENTS` | Comma-separated consented recipient numbers in E.164 format, e.g. `+2348012345678`. Keep private. |
| `CRON_SECRET` | Random bearer secret at least 16 characters long (generate with `openssl rand -hex 32`); mark sensitive. |

4. Confirm Vercel registered the daily production cron from `vercel.json`. Sign in, create an open task due today or earlier, enroll the number in **Account settings**, and use the dashboard to run the cron or wait for the next scheduled run. Check the recipient's WhatsApp and the deployment's runtime logs. The scheduler sends at most one attempt per account per UTC day, so manually triggering the same day does not retry a failed send. A successful API response means Meta accepted the message, not that it was delivered. Check delivery in Meta before relying on notifications.

The test suites mock outbound WhatsApp and OAuth requests; they do not need live provider credentials. A successful database or API test does not verify live WhatsApp delivery.
