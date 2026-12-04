# Putting the CREAM portal online (Render + Postgres + Google Drive copies)

What you end up with: the site at a web address anyone can open (staff phones, the store Surface Pros), live data in a hosted
Postgres database, and an automatic copy of everything saved into your CREAM folder on Google Drive
(the Excel file every hour, plus a dated Excel copy and a full database dump every day).

You need: a GitHub account, a Render account, a Google account (the Drive that will hold the copies). Cost: roughly the Render
"starter" web service plus the smallest paid Postgres plan (check Render's pricing page; avoid the free database tier, it expires).

## 1. Put the code on GitHub
1. On github.com create a **private** repository called `cream-portal` (empty, no README).
2. In Terminal, inside the project folder:
```
git init
git add .
git commit -m "CREAM portal"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/cream-portal.git
git push -u origin main
```
(`.env`, the local database and `data/` are excluded automatically, so no secrets or staff data are uploaded.)

## 2. Create the site on Render
1. render.com > New > **Blueprint** > connect GitHub > pick `cream-portal`. Render reads `render.yaml` and creates the web service, the database and a 1 GB disk.
2. When it asks for the blank values, fill in:
   - `APP_URL`: the address Render gives the site (like `https://cream-portal.onrender.com`; you can fix it after the first deploy).
   - `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`: from the Outlook setup in README ("Connect Outlook"). Leave blank for now to skip emails.
   - `NTFY_TOPIC`, `HEALTHCHECKS_URL`: your phone alert topic and healthchecks.io link (see README "Reliability").
   - Leave the three `GOOGLE_...` ones blank for now.
3. Wait for the first deploy to finish (several minutes).

## 3. Create your admin login
In Render open the web service > **Shell** and run (change the email and password):
```
ADMIN_EMAIL=heinrich@cream.online ADMIN_PASSWORD='choose-a-long-password' ADMIN_NAME=Heinrich npm run create-admin
```
Open the site, sign in, then add the real employees under Manager > Employees and upload the schedule PDF under Scheduling.
(The hosted site starts empty: data from your Mac's test database is not copied over.)

## 4. Connect Google Drive (once)
The site saves files with your permission into the Drive folder set in `DRIVE_FOLDER_ID` (the long code at the end of the folder link). Because that folder already existed, Google requires "full Drive access" for it. Sign in with a Google account that can edit that folder.
1. Go to console.cloud.google.com, create a project called "CREAM Portal".
2. APIs & Services > **Library** > search "Google Drive API" > Enable.
3. APIs & Services > **OAuth consent screen**: User type External; app name "CREAM Portal"; your email as support/developer contact; save. Then click **Publish app** (set it to "In production"). If you leave it in "Testing" the connection stops working after 7 days.
4. APIs & Services > **Credentials** > Create credentials > **OAuth client ID** > Application type **Desktop app** > Create. Copy the Client ID and Client secret.
5. On your Mac, inside the project folder:
```
GOOGLE_CLIENT_ID='paste-id' GOOGLE_CLIENT_SECRET='paste-secret' npm run drive-auth
```
It prints a link. Open it, choose the Google account whose Drive should hold the files, and approve (if Google warns the app is unverified, choose Advanced > continue; it is your own app). Terminal then prints `GOOGLE_REFRESH_TOKEN=...`.
6. In Render > the web service > Environment, set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REFRESH_TOKEN`, and save (it restarts).
7. In the site: Manager > **System Health** > "Save Excel now". The "Google Drive copy" line should say it uploaded, and a **Master Data** folder appears in that Drive folder holding `CREAM Master Data.xlsx`.

## 5. Optional: your own address
Render > the web service > Settings > Custom Domains > add e.g. `staff.cream.online`, then add the CNAME record it shows at your DNS provider. Then update `APP_URL`.

## What gets copied to Drive
Inside your CREAM folder the site keeps three labeled folders (it creates them itself):
- **Master Data / `CREAM Master Data.xlsx`**: ONE file, replaced in place every hour (never a new file per action). Sheets: *By Pay Period* (one line per pay period), *By Month* (hours, sick, PTO and time off per employee per month), then Clock-ins, Time Off, PTO & Sick, Schedule, Schedule Changes, Hours & Labor and Employees, newest first, with Pay period and Month columns you can filter on.
- **Backups / Daily Excel Copies**: one dated copy of the master file per day (last 30 kept).
- **Backups / Database (for restore)**: `CREAM Database - YYYY-MM-DD.json.gz`, a complete dump of every table, one per day (last 60 kept). It includes password hashes, so treat the Drive folder as private. This is the file used to rebuild the database if the host ever loses it.
Loose files from the first version (`cream-data-*.xlsx`, `cream-db-*.json.gz`) are tidied automatically on the first run: the old "latest" file goes to the Drive trash and dated ones move into the backup folders.
