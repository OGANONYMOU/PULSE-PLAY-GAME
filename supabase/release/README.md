# Release runbook: what is done, and what only you can do

## What is already done (in the code on branch `security-launch-hardening`)
- 11 database files in `supabase/migrations/` bring production in line with the app and close every hole the audit found
  (see `docs/AUDIT_FINAL.md`). They were tested against a copy of production's real structure, with real login, real
  file storage and a real mail server.
- `apply.sh` applies them safely; `verify.sql` checks the result; `bootstrap_super_admin.sql` creates your first owner account.
- The website changes (admin fixes, password-reset links, forms, accessibility, honest wallet text) are in the same branch.

Production **right now** fails 11 of 16 safety checks (`verify.sql`). Nothing has been changed there.

## What only you can do (in this order)

### 1. Take a backup  (2 minutes)
Supabase Dashboard -> Database -> Backups. Make sure there is a backup from the last hour (or take a manual one if your plan
allows). If something ever goes wrong, restoring this backup is the way back; the new files cannot be undone one by one.

### 2. Apply the database changes  (about 2 minutes)
In this Claude Code prompt, or any terminal in the project folder:
```
! ./supabase/release/apply.sh --dry-run      # shows the plan, changes nothing
! ./supabase/release/apply.sh                # asks you to type the project ref, then BACKUP DONE
```
It applies the 11 files in order, stops at the first problem (each file is all-or-nothing), then prints a checklist.
**Every line should say PASS.** One line will say WARN until step 4. If any line says FAIL, send me the output.
Do this in a quiet moment: for a few seconds the old website and new rules briefly disagree, so deploy right after.

### 3. Deploy the website  (your normal process)
Merge the branch (or open a pull request) so Vercel deploys it. Deploy right after step 2: the old website reads
columns and functions that no longer exist after the change. In Vercel -> Settings -> Environment Variables set:
- `VITE_SITE_URL` = your real address (for example `https://yourdomain.com`)
- optional: `VITE_SUPPORT_EMAIL`, `VITE_PRIVACY_EMAIL`, `VITE_ERROR_ENDPOINT`

### 4. Create your first owner (SUPER_ADMIN)  (1 minute)
The website cannot make an owner on purpose. Sign up on the live site with your own email and confirm it, then in
Supabase -> SQL Editor open `supabase/release/bootstrap_super_admin.sql`, put your email in, run it. Expect `UPDATE 1`.
Only a SUPER_ADMIN can change other people's roles from then on.

### 5. Supabase email and sign-in settings  (10 minutes)  see `docs/EMAIL_TEMPLATES.md`
- Paste the two email templates (so confirmation and reset links work on phones).
- Set **Site URL** and **Redirect URLs** to your real address.
- **Use your own email sender:** Authentication -> Emails -> SMTP Settings. Supabase's built-in sender allows only a handful
  of emails per hour, so sign-ups and resets will start failing as soon as real people arrive. Resend, Brevo or Mailgun all work.
- Turn on CAPTCHA (Authentication -> Attack Protection) and leaked-password protection (Authentication -> Policies).

### 6. Clean up two files in public storage  (3 minutes)
Supabase -> Storage -> `avatars` bucket (it is public: anyone with the link can see these):
- `br-proofs/br-proofs/388de0b3-538b-4e38-bf5d-cc20845b3a0f/1a11338e-00c3-4733-8561-0e24f673bde0-s1g1-1783850751738.jpg`
  is a battle-royale result screenshot. Open it; if it is only test data, delete it. If it is real, download it and delete it
  here (new proofs go to a private bucket automatically).
- `clips/1a11338e-00c3-4733-8561-0e24f673bde0/1773816028163.mp4` is a video in the avatars bucket. Move it to the `clips` bucket or delete it.
The other two files in avatars are normal profile pictures; leave them.

### 7. Things I cannot decide or do for you
- **Legal:** have a lawyer read Terms and Privacy. They match the product, but that is not legal advice.
- **Payouts:** prizes are in-app PulsePoints. Real money out needs identity checks and a payment provider; none is built, and the site says so.
- **Cancelled tournaments:** an unstarted tournament never expires by itself, because cancelling one means refunding entry
  fees. Tell me if you want that and I will build it with refunds.

## Rolling back
Restore the backup from step 1 (Dashboard -> Database -> Backups) and redeploy the previous website version.

## Re-checking later, any time
`supabase db query --linked -f supabase/release/verify.sql -o table` only reads, and is safe to run whenever you like.
