# Putting the site online with Render and Aiven

Render runs the website. Aiven holds its database. Your own computer keeps its own database for development.

## Local and cloud: how switching works

|               | On your computer                   | Online                                 |
| ------------- | ---------------------------------- | -------------------------------------- |
| Start it with | `npm run dev`                      | a push to GitHub; Render does the rest |
| Database      | your local MySQL                   | Aiven MySQL                            |
| Photos        | the folder `backend/storage/media` | inside the Aiven database              |
| Settings      | `backend/.env`                     | the Environment page in Render         |
| Used by       | you, while building                | your customers                         |

There is no switch to remember. `npm run dev` always uses the local database, so a mistake while developing cannot touch real customers. "Switching to the cloud" means publishing.

What moves, and what does not:

- **New features and database changes** go online with each publish.
- **Data** is copied from local to cloud once, at the start. After that the two are separate: a product added locally does not appear online, and online orders do not appear locally. Add real products on the live site.
- Nothing here ever changes or deletes the local database.

## First time

### 1. Make the GitHub project private

The project `NexOps_AI` on GitHub is public today, so anyone can read the code. On GitHub open the project, then Settings › General › Danger Zone › Change visibility › Private. No password was found in it or in its history.

### 2. Create the database at Aiven

The 30-day trial starts when you create the account, so do this when you are ready for the next steps.

1. Create an account at aiven.io and a new **MySQL** service. Choose a region in or near **Singapore**, where the Render service will run.
2. Wait until the service says _Running_. Its page shows **Connection information**.
3. Download the **CA certificate** there and save it as `backend/aiven-ca.pem`.
4. Copy `backend/.env.cloud.example` to `backend/.env.cloud` and fill in the host, port and password from the same page. Git ignores both files. Do not send the password to anyone or paste it into a chat.
5. Run `npm run cloud:status`. It should say "connected securely".

### 3. Copy your data

```
npm run cloud:copy
```

It saves a backup of the local database, copies everything to Aiven, checks the number of rows in every table, and then copies the photos. It refuses to run if the cloud already holds data. If something fails, it removes what it copied and you can run it again.

Do this before step 4. New sign-ups to the dashboard are closed on the live site, so your owner account has to come across with the data. If its password is short or used elsewhere, change it after you first sign in online.

### 4. Create the site at Render

1. Send the project to GitHub (see "Publishing new work" below).
2. In Render choose **New › Blueprint** and pick the GitHub project. Render reads `render.yaml`.
3. Render asks for these values:

   | Name                                              | Where to find it                                                                |
   | ------------------------------------------------- | ------------------------------------------------------------------------------- |
   | `DB_HOST`, `DB_PORT`, `DB_PASSWORD`               | Aiven, Connection information                                                   |
   | `DB_CA_CERT`                                      | the whole text of `aiven-ca.pem`, opened in Notepad                             |
   | `COMMERCE_ENCRYPTION_KEY`, `TOKEN_ENCRYPTION_KEY` | copy from `backend/.env`; they must be the same or saved connections won't open |
   | `AI_MODEL`, `GROQ_API_KEY`                        | copy from `backend/.env`                                                        |

4. The first start takes a few minutes. Then open the `https://….onrender.com` address Render shows.

If the deploy fails, open **Logs** in Render. A wrong setting is named there, without its value.

### 5. Check it before sharing

- Sign in to the dashboard, open the store, look at the photos.
- Place one test order, then cancel it.
- Upload a photo, press **Manual Deploy › Restart service** in Render, and check that the photo is still there.
- Remove demo products and test accounts.

## Publishing new work

```
npm run deploy:check
```

This looks for passwords in the files, runs the tests, builds the site and saves a backup of the cloud database. It publishes nothing. When it says "everything passed", commit and push to `main` on GitHub. GitHub repeats the tests, and only if they pass does Render publish. Database changes are applied automatically before the new version starts. If one fails, the old version stays online.

To undo a bad release: Render › Events › **Rollback** on the earlier version. Data is not rolled back.

## Backups

| Command                                    | What it does                                                        |
| ------------------------------------------ | ------------------------------------------------------------------- |
| `npm run cloud:status`                     | Shows what is in the cloud database. Changes nothing.               |
| `npm run cloud:backup`                     | Saves the cloud database and photos to the `db-backups` folder.     |
| `npm run cloud:restore -- --file=<backup>` | Loads a backup into an **empty** cloud database, such as a new one. |

Make a backup at least weekly, and **before day 30 of the Aiven trial**: without a paid plan the database is switched off at the end. Backups hold customer details, so keep them private.

## Limits to know before real customers use it

- **Render's free plan sleeps** after about 15 minutes without visitors. The next visitor waits up to a minute, and Messenger replies and background jobs pause meanwhile. Choose a paid plan before launch by changing `plan` in `render.yaml`.
- **Email is not connected.** Customers can register and order as guests, but cannot confirm an address or reset a password.
- **Privacy text** for the store has to be written by the owner.
- **Messenger scanning:** connected Pages use **Auto scan** by default — the server checks Meta about once a minute (every 10 seconds while someone has the inbox open) and hands new customer messages to the AI auto-pilot, so replies do not depend on webhooks being subscribed or delivered (webhooks, when they work, are still the instant path). Owners/managers can switch a Page to **Manual scan** in the inbox; **Sync now** always works in either mode. Auto scan pauses while Render's free plan sleeps and resumes when the service wakes.
- **Facebook login** needs `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` and `META_OAUTH_REDIRECT_URI` (the site address followed by `/oauth/meta/callback`) in Render, and the new address in the Meta app. One Page can send its messages to only one place, so use a test Page locally.

## Technical notes

- `CLIENT_IP_HEADER=cf-connecting-ip`: Render sits behind Cloudflare, which always overwrites this header. The number of proxies in `X-Forwarded-For` is undocumented, so rate limits do not depend on it. Do not set it on a host reachable without Cloudflare.
- `MEDIA_STORAGE_DRIVER=database` stores images in `media_blobs` (migration 0033), because Render's disk is wiped at each deploy. To move to a disk or object storage later, add a driver in `backend/src/shared/storage/`.
- `DB_CA_CERT` takes the certificate as text and repairs lost line breaks. `DB_CA_PATH` takes a file.
- Tested against MySQL 8.4 with Aiven's defaults: TLS with a private CA, `sql_require_primary_key=ON`, `sql_mode=ANSI,TRADITIONAL`.
- Run exactly one instance; rate limits and realtime connections are held in memory.
- `cloud:copy` and `cloud:backup` need `mysqldump` 8.x. Set `MYSQLDUMP_PATH` if it is not found.
