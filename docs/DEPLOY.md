# Putting the site online with Render and Neon

Render runs the website. Neon holds its Postgres database. Your own computer keeps its own Postgres database for development.

## Local and cloud: how switching works

|               | On your computer                   | Online                                 |
| ------------- | ---------------------------------- | -------------------------------------- |
| Start it with | `npm run dev`                      | a push to GitHub; Render does the rest |
| Database      | your local Postgres                | Neon Postgres (Singapore)              |
| Photos        | the folder `backend/storage/media` | inside the Neon database               |
| Settings      | `backend/.env`                     | the Environment page in Render         |
| Used by       | you, while building                | your customers                         |

There is no switch to remember. `npm run dev` always uses the local database, so a mistake while developing cannot touch real customers. "Switching to the cloud" means publishing.

What moves, and what does not:

- **New features and database changes** go online with each publish.
- **Data** is copied from local to cloud once, at the start. After that the two are separate: a product added locally does not appear online, and online orders do not appear locally. Add real products on the live site.
- Nothing here ever changes or deletes the local database.

## First time

### 1. Create the database at Neon

Neon's free plan needs no card and does not expire.

1. Create an account at neon.com and a new project. Choose region **AWS ap-southeast-1 (Singapore)**, where the Render service runs, and Postgres **17**.
2. In the project's compute settings, set autoscaling **minimum 0.25 CU, maximum 0.25 CU**, and leave scale-to-zero on. The maximum cap protects the free monthly compute budget; the database wakes by itself when the site needs it.
3. Open **Connect** and copy the connection string twice: once with **Connection pooling** on (the hostname contains `-pooler`) and once with it off (the direct string). In both, change `sslmode=require` to `sslmode=verify-full`. There is no CA certificate to download; Neon uses a public one.
4. Copy `backend/.env.cloud.example` to `backend/.env.cloud` and put the **direct** string in `CLOUD_DATABASE_URL`. Git ignores the file. Do not send the string to anyone or paste it into a chat: it contains the password.
5. Run `npm run cloud:status`. It should say "connected securely".

The `cloud:*` commands need the PostgreSQL 17 client tools (`pg_dump` and `pg_restore`) installed on this computer. Set `PG_DUMP_PATH` if they are not found.

### 2. Copy your data

```
npm run cloud:copy
```

It saves a backup of the local database, copies everything to Neon, checks the number of rows in every table, and then copies the photos. It refuses to run if the cloud already holds data. If something fails, it removes what it copied and you can run it again.

Do this before step 3. New sign-ups to the dashboard are closed on the live site, so your owner account has to come across with the data. If its password is short or used elsewhere, change it after you first sign in online.

### 3. Create the site at Render

1. Send the project to GitHub (see "Publishing new work" below).
2. In Render choose **New › Blueprint** and pick the GitHub project. Render reads `render.yaml`.
3. Render asks for these values:

   | Name                                              | Where to find it                                                                |
   | ------------------------------------------------- | ------------------------------------------------------------------------------- |
   | `DATABASE_URL`                                    | Neon Connect dialog, pooling **on** (hostname has `-pooler`)                    |
   | `DIRECT_DATABASE_URL`                             | Neon Connect dialog, pooling **off**                                            |
   | `COMMERCE_ENCRYPTION_KEY`, `TOKEN_ENCRYPTION_KEY` | copy from `backend/.env`; they must be the same or saved connections won't open |
   | `AI_MODEL`, `GROQ_API_KEY`                        | copy from `backend/.env`                                                        |

   Both Neon strings must end in `?sslmode=verify-full&channel_binding=require`. The website uses the pooled string; database updates at deploy time use the direct one.

4. The first start takes a few minutes. Then open the `https://….onrender.com` address Render shows.

If the deploy fails, open **Logs** in Render. A wrong setting is named there, without its value.

### 4. Check it before sharing

- Sign in to the dashboard, open the store, look at the photos.
- Place one test order, then cancel it.
- Upload a photo, press **Manual Deploy › Restart service** in Render, and check that the photo is still there.
- Remove demo products and test accounts.

### 5. Make the GitHub project private

The project stays public while it is being built. Once the site is deployed and checked, make it private: on GitHub open the project, then Settings › General › Danger Zone › Change visibility › Private. Render keeps working after that (it connects through the GitHub app), and GitHub's free private-repo test minutes cover this project's checks.

## Publishing new work

```
npm run deploy:check
```

This looks for passwords and connection strings in the files, runs the tests, builds the site and saves a backup of the cloud database. It publishes nothing. When it says "everything passed", commit and push to `main` on GitHub. GitHub repeats the tests, and only if they pass does Render publish. Database changes are applied automatically before the new version starts. If one fails, the old version stays online.

If a change needs a **new setting** in Render, add it on Render's Environment page **before** merging or pushing that change; otherwise the new version cannot start.

To undo a bad release: Render › Events › **Rollback** on the earlier version. Data is not rolled back.

## Rehearsing a risky database change

Before a migration or data change you are unsure about, rehearse it on a **Neon branch**: in the Neon console create a branch of the production database (it is a copy that shares storage, so it is quick), point a scratch copy of `backend/.env.cloud` at the branch's direct connection string, run the migration and a quick check there, then delete the branch. Production data is never touched. For a local dump file, `npm run db:rehearse -w backend -- --dump=<file>` does the same against the local test database.

## Backups

| Command                                    | What it does                                                        |
| ------------------------------------------ | ------------------------------------------------------------------- |
| `npm run cloud:status`                     | Shows what is in the cloud database. Changes nothing.               |
| `npm run cloud:backup`                     | Saves the cloud database and photos to the `db-backups` folder.     |
| `npm run cloud:restore -- --file=<backup>` | Loads a backup into an **empty** cloud database, such as a new one. |

Make a backup at least weekly, and before any risky change. Neon's free plan can only rewind a few hours, so these files are the real backup. Backups hold customer details, so keep them private.

Free-plan limits to watch in the Neon console: about **1 GB of storage** (photos count) and **5 GB of data sent out per month** (every photo view counts). `cloud:status` shows the storage in use.

## Limits to know before real customers use it

- **Render's free plan sleeps** after about 15 minutes without visitors, and the Neon database scales to zero while idle. The next visitor waits for both to wake, up to a minute. Choose a paid plan before launch by changing `plan` in `render.yaml`.
- **Do not add an uptime pinger** that keeps hitting the site or its health check to stop it sleeping. That also keeps the Neon database awake and can use up the free monthly compute budget; when the budget runs out, the database stops until the next month. Sleeping is what makes the free plans last.
- **Email is not connected.** Customers can register and order as guests, but cannot confirm an address or reset a password.
- **Privacy text** for the store has to be written by the owner.
- **Messenger scanning:** connected Pages use **Auto scan** by default — the server checks Meta about once a minute (every 10 seconds while someone has the inbox open) and hands new customer messages to the AI auto-pilot, so replies do not depend on webhooks being subscribed or delivered (webhooks, when they work, are still the instant path). Owners/managers can switch a Page to **Manual scan** in the inbox; **Sync now** always works in either mode. Auto scan pauses while Render's free plan sleeps and resumes when the service wakes, which also lets the database sleep. If Render moves to an always-on paid plan, revisit the scan interval or the Neon budget: scanning every minute keeps the database awake around the clock.
- **Facebook login** needs `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` and `META_OAUTH_REDIRECT_URI` (the site address followed by `/oauth/meta/callback`) in Render, and the new address in the Meta app. One Page can send its messages to only one place, so use a test Page locally.

## Technical notes

- `CLIENT_IP_HEADER=cf-connecting-ip`: Render sits behind Cloudflare, which always overwrites this header. The number of proxies in `X-Forwarded-For` is undocumented, so rate limits do not depend on it. Do not set it on a host reachable without Cloudflare.
- `MEDIA_STORAGE_DRIVER=database` stores images in `media_blobs` (migration 0033), because Render's disk is wiped at each deploy. To move to a disk or object storage later, add a driver in `backend/src/shared/storage/`.
- Two connection strings: the app uses the **pooled** one (`-pooler` hostname, PgBouncer in transaction mode); migrations, `pg_dump` and `pg_restore` use the **direct** one, because they need a real session (advisory lock, transactional DDL). Both use `sslmode=verify-full`; there is no CA file to manage.
- Database updates run at each deploy/restart and wake the Neon compute briefly. That is fine because deploys are rare; do not add a restart cron.
- Tested against Postgres 17 (CI and Neon), not against other versions' defaults.
- Run exactly one instance; rate limits and realtime connections are held in memory.
- `cloud:copy`, `cloud:backup` and `cloud:restore` need `pg_dump`/`pg_restore` 17. Set `PG_DUMP_PATH` if they are not found.
