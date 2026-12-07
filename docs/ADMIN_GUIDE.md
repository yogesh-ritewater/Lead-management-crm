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
