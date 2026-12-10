# CREAM Staff Portal

Time clock, time-off requests, and the Cream calendar in one site for the store computers.
Next.js 14 · TypeScript · Prisma · Microsoft Graph (Outlook email + calendars).

## Run it locally

```bash
npm install
cp .env.example .env        # then set SESSION_SECRET and CRON_SECRET to long random strings
npx prisma db push          # creates the SQLite dev database
npm run db:seed             # creates the 8 staff from the schedule (temp password printed)
npm run dev                 # http://localhost:3000
npm test                    # 24 unit tests
```

Seeded logins: `heinrich@cream.online` (Admin), `john@cream.online` (Manager). The other six emails are
**placeholders**. Pay rates are all $0. Fix both under Manager > Employees before using it for real.

## Production

1. In `prisma/schema.prisma` change `provider = "sqlite"` to `"postgresql"` and set `DATABASE_URL`.
   (Enums are stored as strings and money as integer cents, so nothing else changes.)
2. Deploy anywhere that runs Node (Vercel + Neon/Supabase, Railway, a small VPS). Set the env vars in `.env.example`.
3. Set `NODE_ENV=production` and serve over HTTPS (session cookie is `secure` in production).
4. Schedule a call every 5-10 minutes to the 10-hour alert endpoint:
   `curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR-SITE/api/cron/alerts`
   (Vercel Cron, cron-job.org, or Windows Task Scheduler all work.) The dashboard also checks on every load.

## Connect Outlook (Microsoft 365)

Your `@cream.online` mailboxes are Outlook, so the site uses Microsoft Graph for both email and calendars.
Someone with Microsoft 365 admin rights needs to do this once:

1. Entra ID (portal.azure.com) > App registrations > New registration ("CREAM Portal").
2. API permissions > Microsoft Graph > **Application** permissions: `Mail.Send` and `Calendars.Read`. Grant admin consent.
3. Certificates & secrets > New client secret. Put tenant ID, client ID, and secret in `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`.
4. **Important:** by default these permissions reach every mailbox in the company. Restrict the app to just
   `info@` and `events@` with an Exchange Online Application Access Policy
   (`New-ApplicationAccessPolicy -AccessRight RestrictAccess -AppId <client id> -PolicyScopeGroupId <mail-enabled group containing the two mailboxes> -Description "CREAM portal"`).
5. Until step 3 is done, emails are saved as status `LOGGED` (listed under Manager > System Health > Emails, marked NOT SENT) and the calendar shows a notice. After step 3, use **System Health > Send a test email** to prove it works.
6. Time-off emails (submitted, approved, denied, cancellation requested/decided, manager cancelled) always go **To the person who asked and Cc every active Manager and Admin**.

No admin access? Fallback for the calendar only: publish each Outlook calendar (Calendar settings > Shared calendars >
Publish a calendar > ICS) and put the links in `CAL_ICS_URLS`. Limitation: recurring events aren't expanded in ICS mode.
Email still needs Graph (or swap `lib/mailer.ts` for Resend/SendGrid).

## How it behaves

| Who | Can do |
| --- | --- |
| Public (no login) | See the calendar: Outlook events + approved time off (names only) |
| Employee | Clock in/out, see own hours per shift and per pay period, request time off, see own pending requests, see the posted schedule |
| Manager (tier 2) | Everything visible: all hours/labor, all requests with reasons, sick call-outs. Can edit time cards, mark sick, and edit days on a posted schedule. **Cannot** upload schedules, approve requests, manage employees/pay rates, or change payroll settings |
| Admin manager (tier 1) | All of the above + upload schedules, approve/deny (with signature + email to employee), manage employees and pay, payroll settings |

- Staff are signed out after 5 idle minutes (shared computers). Sessions last 10 hours.
- A shift open 10+ hours emails info@ (cc John, Nicole, Heinrich) once.
- Pay periods are 14 days, anchored on Nov 2, 2026 (Nov 16-29 is the current one; Nov 30-Dec 13 is next).
- Calendar colors: gold = store events, green = approved time off, amber = pending (requester + managers), red = sick (managers), blue = scheduled shifts (signed-in staff).

## Calendar, PTO and events

- Time-off days: employees tick **Full day** or any of Opening / Mid-day / Closing. If PTO is enabled on their profile they also answer "Use PTO? Yes/No" per day.
- The submission date is set automatically and shown to managers (email + Time Off page) and to the employee under My requests.
- Days off: on a posted day, anyone on that week's schedule with no shift shows as a purple dashed "Day off" (signed-in staff only).
- Events: managers, and employees with "Can add and edit calendar events" on their profile, get **+ Add event**. Events are gold with a star, separate from blue work shifts.

## Schedule PDF format (what the parser expects)

One page per week. Header `Year: 2026` and `Week: November 30 - December 6`. Seven day blocks (Monday..Sunday), each with employee
columns (name over role) and rows `Open / Shift 2 / Close`. A time range in a cell (`08:30am-4:30pm`) is a shift; text without times
(e.g. `Break Coverage / As Needed`) is posted as a note. **Gray = unavailable, black = approved time off.**
Employees are matched by "Name on the schedule PDF" (set per employee). The parser reads the PDF directly (no AI guessing) and
shows a preview; days that already have a posted schedule ask before being overridden.

## Payroll estimate assumptions (edit under Payroll Settings)

2026 defaults: Social Security 6.2% to $184,500 · Medicare 1.45% · FUTA 0.6% on first $7,000 · NJ UI + Workforce funds 2.8% on first $44,800
(new-employer rate) · NJ employer TDI 0.5% (new-employer rate). Replace the NJ rates with your NJDOL notice. Hourly staff get 1.5x after 40 hrs in a
Mon-Sun week; salary = annual / 26 per pay period; sick hours are paid. Workers' comp and other costs are optional % fields (default 0).
Year-to-date wages are computed from time cards so the wage-base caps kick in. This is a budgeting estimate, not a payroll filing.

## Known gaps

- Time-off approvals live in this site's calendar; they are not written back to the Outlook calendar.
- Signature is a typed name plus timestamp and the acknowledgement checkbox (stored with the request).
- Not yet run end-to-end against a database in the build sandbox. See "First-run checklist".

## First-run checklist

1. Sign in as Heinrich > Manager > Employees: fix emails, set pay rates and "Name on the schedule PDF".
2. Manager > Schedule Upload: upload `tests/fixtures/CREAM_Schedule.pdf`, check the preview, post it, confirm it shows on the calendar.
3. Clock in/out as an employee; confirm hours show on the dashboard and Manager > Hours & Labor.
4. Submit a time-off request as an employee; approve it as Admin; confirm the email (Manager > Overview > Recent emails) and the green calendar entry.
5. Use **+ Add time entry** to add a punch that is 10+ hours old and open; hit `/api/cron/alerts` with the secret; confirm the alert email row.

## Reliability (what protects the data from malfunctions)

- **Journal**: every clock-in/out, time-card save and time-off request is written to `data/journal-YYYY-MM.jsonl` (plain files, outside the database) before it is saved, then marked ok or failed. `npm run reconcile` lists punches that never reached the database; `npm run reconcile -- --apply` restores them.
- **Read-back check**: after saving, the app reads the record back. If it is not there, that counts as a failure.
- **Instant alerts**: any failed save, or a failing health check, alerts you on every channel you set up (phone push via ntfy, Microsoft email, optional Slack/Teams webhook). The employee sees a clear message instead of a silent failure.
- **Health checks every minute**: database write + read-back, journal folder writable, disk space, database integrity (every 30 min), backups current.
- **Backups**: a consistent snapshot every hour (`BACKUP_EVERY_MIN`), newest 48 plus one per day for 30 days, optional second copy in `BACKUP_COPY_DIR`. SQLite only; for production Postgres use the host's managed backups with point-in-time recovery.
- **Watchdog**: set `HEALTHCHECKS_URL` (free at healthchecks.io). The app pings it each minute while healthy; if the pings stop (site down, computer asleep, internet out) the service alerts you. A site that is down cannot alert by itself, which is why this outside check exists.
- **Admin page**: Manager > System Health shows status, last backup, recent alerts, and has Test alert / Back up now buttons. `GET /api/health?token=CRON_SECRET` is available for outside uptime monitors when the site is hosted online.

## Excel copy of your data
The site rebuilds `data/exports/cream-data-latest.xlsx` every hour (plus one dated copy per day, last 90 kept) with sheets for By Pay Period, By Month, Clock-ins, Time Off, PTO & Sick, Schedule, Schedule Changes (only edits saved to the main calendar), Hours & Labor (every pay period, newest first) and Employees. If it ever fails to save, you get the same alert as a failed punch. Admins can also download a fresh copy from Hours & Labor ("Download Excel") or press "Save Excel now" on System Health. Settings: `EXCEL_EVERY_MIN`, `EXPORT_DIR`; if `BACKUP_COPY_DIR` is set a second copy goes to its `exports/` folder.

## Schedule edits are a draft until you Save
In Scheduling > Edit Weekly Schedule, edits are held as unsaved changes (a yellow bar shows the count). Nothing reaches the main calendar, payroll or PTO hours until you click "Save schedule changes". "Discard changes" throws them away; "Review list" lets you undo one at a time. Drafts survive a refresh.

## Jersey City payroll tax and employee addresses
Payroll Settings has a Jersey City payroll tax rate (1%) and the list of Jersey City zip codes. Each employee's home address is entered under Employees (or by the employee under My profile). Employees whose zip is not on the list are charged 1% of gross pay as an employer cost; residents are exempt; employees with no zip are flagged on Hours & Labor and not taxed. Employees can edit only their phone, address, email and password under "My profile".


## Shift alerts (managers)
The alert goes to every active Manager/Admin (one email, plus a popup on their dashboard). They run inside the site every minute and also when `/api/cron/alerts` is called, so keep that 5-minute ping (cron-job.org) if the host can go to sleep.

1. **Still clocked in 4 hours after the shift**: when someone has not clocked out 4 hours after the end of their scheduled shift (from the posted schedule), managers are told they may have forgotten to clock out, or may still be working. Once per punch. The older 10-hour alert still runs too.
The portal does not track breaks and sends no break alerts.


## Calendar events and sick / no show marks
- **Events:** on the dashboard calendar (week or month view) click any event you are allowed to edit; a box opens with title, date(s), time, notes, Save and Delete. Outlook events (info@, events@) are read-only here; change those in Outlook.
- **Scheduling > weekly editor:** click a cell for Save shift, Save note, Requested off, Day off (gray), Mark PTO, **Sick (green)**, **No show**, Remove sick / no show mark, and Clear this cell. The grey "day..." button above each person does the whole day. Like every other edit these are held as a draft until "Save schedule changes".
  - **Sick** keeps the shift on the board, paints it green, and records paid sick hours equal to the hours that shift was scheduled (whole day: every shift that day). The hours show on the employee's own My hours, Time Cards, Hours & Labor, payroll and the Excel file. If the shift's times are edited later, the sick hours follow.
  - **No show** paints the shift dark red and records it at 0 hours (shown on Time Cards and in Excel).


## Payroll Summary tab (Hours & Labor)
Manager > Hours & Labor > pick a pay period (or a custom range) > **Download Excel (this period)**. The **first tab, Payroll Summary**, has one line per employee: regular hours, overtime hours, total hours worked, PTO hours, sick hours, **total paid hours** (worked + PTO + sick) and a no-show count, with a TOTAL row. The rest of the workbook (clock-ins, time off, schedule, By Pay Period, By Month, Hours & Labor with pay and taxes) is unchanged. The Hours & Labor page itself now also shows a Total paid hrs column. The hourly copy saved to Drive shows the current pay period on this tab.

## Shift swaps
On the main calendar, any signed-in person can click **another employee's upcoming shift** and choose **Request a shift swap**. They pick one of their own shifts from a dropdown to give in return (a true trade). Steps: (1) the other employee gets a popup + email and must **Accept** (or Decline) on their Home page; (2) once accepted, every manager gets a popup + email and **any Manager or Admin** can Approve or Deny under **Manager > Shift Swaps**; (3) on approval the two shifts move on the calendar automatically (hours, payroll and reports follow) and everyone is emailed. Both shifts must be in the same week (Monday to Sunday), and neither may be on a day that has passed. A swap is blocked if it would double-book someone, hits time off, involves a sick/PTO/no-show mark, or is for a day that has already passed. The requester can cancel while it is still open. Approval re-checks the schedule, so a swap that went stale is refused rather than applied wrongly.

## Marking shifts from the main calendar (managers)
Signed in as Manager or Admin, click any shift on the **main dashboard calendar** that is **today or earlier** to get the same menu as Manager > Time Cards & Sick: **Apply Sick Time**, **Apply PTO**, **No Show**, **Requested Off**, and **Remove mark**. Sick and PTO are paid for the hours that shift was scheduled and flow into the employee's My hours, Time Cards, Hours & Labor, payroll and the Payroll Summary. A No Show counts 0 hours. Future shifts keep the shift-swap menu instead.

## HR & Employee Records in Google Drive
Separate from the portal's data folder, the portal keeps an HR tree in Drive: `HR & Employee Records` > `Employees - Active` > one folder per employee (e.g. `John Walker`) > `Note To Files`; plus `Employees - Terminated`. If a folder named `HR & Employee Records` already exists in Drive the portal uses it (or set `HR_FOLDER_ID` on Render to point at one); otherwise it creates it in My Drive. You can add your own files and folders to it; the portal only touches the structure above.
- **Create employee** (Manager > Employees) with "Active" ticked creates the employee's folder and its `Note To Files` folder. If a folder already exists it is reused and any missing `Note To Files` folder is added.
- **Terminate employee** (button next to Save, with a confirmation) stops them signing in (hours and pay history stay for reports) and moves their whole folder to `Employees - Terminated`. Turning "Active" back on (admin) moves it back. Renaming an employee renames the folder.
- **Sync Drive folders** (top of the Employees list) repairs everything in one click: it creates missing folders for active employees and moves terminated employees' folders. Drive trouble never blocks saving an employee; the page tells you what happened.
- The old `Notes to File/<employee>` folders from FULL-7 are left as they are; new notes go to the HR tree.

## Schedule PDFs in Drive
When an admin posts a schedule (Manager > Scheduling > Read schedule > Post), an untouched copy of the PDF is saved in the portal's main Drive folder under `Schedules`, named like `Sept 14-20 (2026).pdf`, `Mar 30-Apr 5 (2026).pdf` or `Sept 30-Oct 6 (2024).pdf` (month abbreviations: Jan Feb Mar Apr May June July Aug Sept Oct Nov Dec; a PDF with several weeks is named for the whole range; a range that crosses New Year shows both years). Re-uploading the same week replaces that file. If nothing was posted (all days kept their existing schedule), no copy is saved. A Drive problem never stops the schedule from posting.

## Notes To File (Manager > Notes To File)
Any manager can write a Note To File: pick the employee (their **position fills in automatically**, and can be edited), then enter Date of incident, Date of note (today by default), Manager / supervisor (your name by default), Description of incident, Action taken (if any), and Notes for future reference. **Create Note To File** makes a PDF and saves it in the employee's Drive folder: `HR & Employee Records/Employees - Active/<Employee>/Note To Files/Note to File - Incident <date> - Written <date time>.pdf` (each note gets its own file name, so none overwrite another; terminated employees' notes go to their folder under Employees - Terminated). The same page lists notes created, with an Open PDF link and a Retry button if Drive was unavailable (failed saves also retry automatically). **Delete** (with a confirmation) removes a note from the list and moves its Drive PDF to Drive's Trash (recoverable there for 30 days). If Drive can't be reached the note is kept so you can retry.

## Time clock (Manager > Time Cards & Sick)
Laid out like the Dutchie Time clock: one card per employee who clocked in during the date range (search by name at the top), each showing Clocked in, Clocked out, Total and a pencil. The pencil opens the **Adjust employee clock** window (Start date, End date, Comment, **Adjust**). **+ Add time entry** opens the same window with an employee picker for a punch that was missed completely. Leave End date empty only for someone still working. Admin managers (not regular managers) also see a **Delete** button in that window, which removes the whole entry and its records in the punch journal (after a confirmation); the only trace left is a line saying who deleted an entry for whom, with no punch times. Older Drive backup snapshots taken before the delete still contain the entry until they age out.

## Events limited to certain employees
Managers and Admins see a **Show this event to** checklist when they add or edit a calendar event (on both the week board and the month view). Leave nobody ticked and everyone sees the event as before. Tick one or more employees and the event is shown only on the manager dashboards and to those employees; it is hidden from everyone else, including people who are not signed in. Managers see "Only shown to: ..." on such events. Employees who are allowed to edit events can still edit an event they can see, but only managers can change who it is limited to. Events that existed before this change stay visible to everyone. (Adds one column, `visibleTo`, to the events table; `prisma db push` does this safely on deploy.)

## Profile pictures (avatars)
Everyone, managers included, can set a picture under **My profile > My picture**: pick one of the 40 built-in pictures (files in `public/avatars`, names in `lib/avatarList.ts`) or upload their own (JPG, PNG or WebP; the browser crops it square and shrinks it to 256 px, and it is stored in the database table `UserAvatar`). It shows as a round picture in place of the star next to the welcome on the home page; with no picture the star stays. Each built-in picture can belong to only one active person: pictures other people have are not offered, and the database enforces it (each built-in picture is a primary key in `AvatarClaim`). When someone is deactivated or terminated, their picture (built-in or uploaded) is removed automatically and the built-in one becomes available again. Reactivated people start with the star.

## Clock in and out at the store only (Admin > Clock-in Location)
Off by default, so deploying this changes nothing until an Admin sets it up. When ON, **clocking in and clocking out** work only from (1) the store's internet connection (the address the site sees; IPv6 is matched by its network half), or (2) a computer or tablet an Admin authorized (a secret cookie on that device; only its hash is stored in `ClockDevice`). Managers can still add or fix any entry on Time Cards & Sick (for example if someone leaves without clocking out). Only Admins see or change this page. **To set up:** at the store, signed in as Admin, open Manager > Clock-in Location and tap *Use this connection and switch ON*; on each store computer, tap *Authorize this device*. **To undo:** switch it OFF on the same page (instant, nothing else is affected). Phones on the store Wi-Fi share the store's address and so can clock in; phones on cellular or home internet cannot.

## Message board (Manager > Messages)
Any manager can post a message that appears as a red banner at the very top of the Home page for the people chosen: **Everyone**, or specific people from the "Send to" checklist. With no live message nothing is shown at all. Each person presses **Got it** to hide a message for themselves (the banner shows the next one, "N more message(s)"); a manager can **Take down** a live message to remove it for everybody. The Messages page shows what is live now (with "Got it: 3 of 18"), and a history of taken-down messages. Messages are up to 500 characters. (Adds tables `Message` and `MessageAck`.)

## Tasks (top menu, next to Manager)
A to-do list for managers and the Admin only. Top: a week strip (Previous/Next week, Today) with each task on its due day; click a chip to open it. Below: the list (Overdue, Today, This week, Later, Completed) with a checkbox, the task name (click it to open the **Edit task** window), who it is assigned to, the due date, and a trash button. The window edits the name, notes, due date, time, **Assigned to** (any active manager) and **Show on their Outlook calendar**, and has Save changes, Mark done and Delete. Filters: **My tasks**, **I assigned**, **All managers**. When you assign a task to someone else they get a popup on their dashboard. The person who made a task, the person it is assigned to, and the Admin can change or delete it; other managers can look but not change it.

**Outlook sync** uses the Microsoft Graph connection the portal already has (the same `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`). Each task is copied to the assignee's Outlook as a Microsoft To Do task in a list named **CREAM Tasks** (shown in Outlook > My Day/Tasks and the To Do app) and, if "Show on calendar" is on and there is a due date, as a calendar entry named "Task: ..." (all day, or 30 minutes at the due time). Changes, completing, reassigning and deleting in the portal update Outlook straight away. If someone ticks a task off in Outlook, the portal marks it done within a few minutes (on the 5-minute cron call, when the Tasks page opens, or with **Sync now**). Edits to the title or date made inside Outlook are not copied back. **One-time setup for this:** in Azure (Entra) > App registrations > your portal app > API permissions, add *Application* permissions **Tasks.ReadWrite.All** and **Calendars.ReadWrite** (the app already has Mail.Send and Calendars.Read) and click Grant admin consent. Until then tasks work normally in the portal and the Tasks page shows "Outlook problem" on them with the reason. (Adds table `Task`.)
