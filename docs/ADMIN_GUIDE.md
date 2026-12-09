# Rite Solar Lead CRM — Admin guide

For the Admin. Sign in, then use **Users** and **Lists** in the top menu.

## Add a user

1. Go to **Users** and open **Add a user**.
2. Fill in name, work email and role (Telecaller, Calling Manager or Admin), and type a first password of at least 8 characters.
3. Click **Add user**. Give the password to the person yourself, not by message or email.

A new telecaller gets the 150-call daily target. The manager can change it on **Assign today**.

## When someone leaves, or forgets their password

- **Switch off** on their row stops them at once, even if they are signed in. Nothing is deleted.
- If the row says **Reassign these leads**, the manager moves the leads. Use **Take back** on **Assign today**, or the owner box on each lead page.
- **Set password** gives a new password to someone who forgot theirs.
- **Switch on** brings the account back.

## Edit a dropdown

Go to **Lists**. Each box is one dropdown: lead source, segment, appointment time slot, and the reasons for "not interested" and "not eligible".

- **Add** puts a new value at the end of the list.
- **Switch off** hides a value from the forms. Old calls keep their wording, so values are never deleted. **Switch on** brings one back.

## Making the master sheet from raw exports

**Master sheet**: choose the day's raw exports (VocalLabs, Raya, WhatsApp, Website, FE: several files at once) and click **Make master sheet**. Check the table of files: each one should say how it was read. A file "Not recognised" has no phone column.
- For a Website or FE file, put the platform in its file name (e.g. "Website leads 06-12-2026.xlsx") or pick it under "Source when a file doesn't say".
- Name Raya files by district, as today (e.g. "Chtt. Sambhaji Nagar 2-12-2026.csv"), so the district is filled in.
- **Download master sheet** to paste the new rows into the Google Sheet. **Import new leads** saves them to Unassigned, which is the same as uploading the downloaded file on Import leads.

## New leads in the Google Sheet

Once the sync is set up (README → Google Sheet sync), every import also adds its new leads under the last row of "RS Maha Leads". After saving, a green line says which rows were added. If an amber line says the leads were **not added to the Google Sheet**, they are still saved in the CRM. Open **Import leads**, find the batch under Recent imports, and click **Add to sheet**. Numbers already in the sheet are never added twice. Don't paste the downloaded master sheet into the Google Sheet by hand once the sync is on, or those rows will appear twice.

## Calling updates from the Google Sheet

Telecallers who write their calls in "RS Maha Leads" (date of calling, their name, stage, follow-up date, remarks, visit date) can have that work brought into the CRM:

1. In Google Sheets, open the RC Lead Tracker, go to the "RS Maha Leads" tab and choose **File → Download → Microsoft Excel (.xlsx)**.
2. Open **Import leads → Calling updates from the sheet**, choose the downloaded file and click **Check the sheet**. Nothing is saved yet. The panel lists the leads that changed, the new rows, and any rows it can't add.
3. Click **Bring in N changes**.

What happens:
- Each lead gets the sheet's status, owner, next call date and appointment.
- Its history gets a note with the row as it now reads.
- New rows become new leads.

If the CRM has a call for that lead on or after the sheet's date of calling, the CRM's result is kept, and the lead shows as "kept the CRM's newer call". Running it twice changes nothing the second time.

## District master contacts

**Batches → Contacts by district**: type the number of contacts in the master consumer data for each district. The page then shows how many are left.

## Backups and restoring one

The database is PostgreSQL. The hosting provider should take a daily automatic backup kept for at least 7 days (spec §11). Once a month, also save a full copy in Rite Solar's Google Drive:

```powershell
pg_dump --format=custom --file=leadcrm_YYYY-MM-DD.dump "postgres://USER:PASSWORD@HOST:5432/leadcrm"
```

To restore a copy:

1. Stop the app, so nobody saves calls during the restore.
2. Restore into an empty database:

   ```powershell
   pg_restore --clean --if-exists --no-owner --dbname="postgres://USER:PASSWORD@HOST:5432/leadcrm" leadcrm_YYYY-MM-DD.dump
   ```

3. Start the app and open the **Dashboard** to check the numbers look right.

Calls saved after the backup was taken are lost, so tell the team which day the data goes back to.

With a managed database service, the provider's "restore to a point in time" is usually the easier route.

## Nightly job

The nightly job closes leads that could not be reached (6 or more unanswered calls over 7 or more days) and writes each telecaller's day into the daily stats. The server must run it once a night after midnight IST:

- either `npm run job:nightly` on the server,
- or a scheduled request to `/api/cron/nightly` with the header `Authorization: Bearer <CRON_SECRET>`.

## Moving the Google Sheet into the app (migration day)

Run this once, on go-live day:

1. Download the "RS Maha Leads" tab as .xlsx (**File → Download**). Do not edit the sheet.
2. Make sure the five telecaller accounts exist: Naina, Shivani, Pallavi, Anushree and Bharti.
3. Try it first. Nothing is saved:

   ```powershell
   npm run migrate:sheet -- "RS Maha Leads.xlsx" --dry-run
   ```

4. Check the two checks in the output:
   - the status counts in the app equal the mapping;
   - 50 random rows match the sheet.

   Also look through the files in `migration-output/`: the mobile problems, the unmatched district spellings for review, and the 50-row comparison.
5. Run it again without `--dry-run`.
6. Make the sheet read-only.

Running it a second time adds nothing: numbers already in the app are skipped.

Every sheet row becomes a lead, copied as written: nothing is made up. A cell the sheet leaves blank stays blank, and each lead keeps its sheet row number and stage. Specifically:

- A number written oddly ("p:+1 98…", "+91 0 98…") is cleaned, and what was written is shown on the lead. When no number can be read, the lead is saved without one.
- A number that appears on an earlier row is still its own lead, linked to the first one.
- Open leads with no date in the sheet get no next-call date.
- Only the company's own numbers are skipped.

These leads are counted on the **Dashboard** under **Sheet leads to sort out**. Click a count to open the list:

- **No next-call date**: pick a telecaller, a first call date and how many per working day, then click **Give them dates**. Callbacks go first.
- **Appointment without a date**: open the lead and log the call that fixes the visit date.
- **No valid number**: open the lead and type the number under **Fix the number**.
- **Same number as an earlier row**: compare the two leads, then click **Mark as duplicate** on the extra one.
- **District not recognised**: the spelling as written, for review.

To redo the move (for example on go-live day with a fresh download), add `--replace`. It first removes every lead the earlier migration wrote, with its history.

## Leads that need a number

Daily imports work the same way: a lead whose number can't be read is saved, not rejected. **Unassigned → Needs a number** lists these leads with what was written in the file. Open one, type the right number under **Fix the number**, and click **Save number**. The lead then joins the unassigned leads for **Assign today**. If another lead already has that number, the app says which one. The manager or admin can also correct a wrong number on any lead with **Change the mobile number**. The lead's history keeps the old value.

## Assigning leads (Assign today)

1. Pick the **Lead date** range (From – To) and click **Apply**. Only unassigned leads that came in on those dates are given out. With no dates, all unassigned leads count. Leads with no lead date are left out when a range is set; the page says how many.
**Once, then whenever the team changes:** open **Set districts** (link under the Assign today table, or `/assign/districts`) and tick the districts each telecaller covers. A district can have more than one telecaller. Click **Save districts**. The **Her districts** column on Assign today shows what is saved.

2. Type how many new leads each telecaller gets (the box is filled with her room left under the daily target).
3. The leads are given out by district, newest lead date first:
   - a lead from a district someone covers goes to her; when two people cover it, they share it evenly;
   - leads with no district, or from a district nobody being given leads today covers (for example she is on leave), are shared equally among everyone being given leads.
   A covered district's extra leads stay unassigned for the next day rather than going to someone else.
4. Click **Assign N leads**. It first shows the exact leads each person would get and how many came from her districts (you can download them as CSV). A red line names anyone who would go over the daily target.
5. Click **Assign these leads** to give out exactly that list, or **Close** to change the numbers.

If there are not enough leads, everyone still gets what there is, and the message says who got fewer, for example "Bharti got 80 of 150". Two managers can never give out the same lead: a lead always has one owner, so it can never sit in two lists.

**See who got which leads** lists every lead given out on a day: who got it, who assigned it, and who has it now if it was moved later. The **Given today** number on each row opens that person's list.
