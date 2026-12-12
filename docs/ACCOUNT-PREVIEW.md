# Optional account UI preview

`GET /account` is a UI preview, not an authentication service. It provides Sign in, Create account and recovery views in English/Bengali. Phone is optional profile information: no phone login, OTP or SMS integration exists.

- Password visibility, confirmation validation, minimum 12-character signup password, keyboard-accessible tabs and guest navigation.
- No authentication fetch, account/session creation, reset email, credential storage or Remember me persistence. The page explicitly labels these limitations.
- Submit buttons remain disabled without JavaScript. Fields intentionally have no submitted names; no POST route accepts this preview.
- Password inputs are cleared when switching views and after a valid preview submission.
- Registration includes Terms/Privacy links. Existing downloader remains accessible without an account.
- Account preview is excluded from indexing and tutorials; the sidebar links to it, with a desktop header shortcut. Theme/wallpaper settings are unchanged.

Real authentication would require separately specified persistent storage, verified recovery delivery, credential hashing, secure sessions, CSRF protections, rate limits and account lifecycle controls. None are implied by this UI.
