# Email templates (one-time Supabase dashboard setting)

**Why:** the default confirmation and password-reset links only work if they are opened in the *same browser* that
asked for them. On phones people often tap the link inside Gmail, which opens a different browser, and nothing
happens. These two templates make the links work from anywhere. The app already handles them
(`src/pages/AuthCallback.tsx`); this was tested end to end with the real Auth service, opening each link in a
different browser from the one that requested it.

**Where:** Supabase Dashboard -> Authentication -> Emails (older UI: Authentication -> Email Templates).

## 1. "Confirm sign up" template
Subject: `Confirm your PulsePlay email`
```html
<h2>Confirm your email address</h2>
<p>Follow the link below to confirm your email address and finish signing up.</p>
<p><a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup">Confirm email address</a></p>
```

## 2. "Reset password" template
Subject: `Reset your PulsePlay password`
```html
<h2>Reset your password</h2>
<p>Follow the link below to choose a new password. If you did not ask for this, ignore this email.</p>
<p><a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery">Reset password</a></p>
```

## 3. Settings that these links depend on
- Authentication -> URL Configuration -> **Site URL** = your real site address (the same value as `VITE_SITE_URL`).
  The links above are built from it.
- Same page -> **Redirect URLs**: add `https://YOUR-DOMAIN/**` (and `http://localhost:5173/**` if you test locally).
- Authentication -> Providers -> Email: keep **Confirm email** turned ON.

Until the templates are changed, sign-up and reset still work when the link is opened in the same browser; if it is opened
elsewhere the app now explains what to do instead of doing nothing.
