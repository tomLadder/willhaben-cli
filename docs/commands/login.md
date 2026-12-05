# login

Authenticate with willhaben using OAuth 2.0 PKCE flow.

## Usage

```bash
willhaben login [email]
```

## How It Works

`willhaben login` opens a local login page in the browser:

- **No account logged in yet:** "Sign in with willhaben" opens a willhaben window. If the browser is logged in to willhaben, that account is used and the window closes again right away; otherwise you log in there.
- **Accounts logged in:** the page lists them, marks the active one and shows whether each session is still valid. Per account you can **switch to** it (make it the active one) or **re-authenticate** it if its session expired. **Add account** logs in another one.

Re-authenticating and adding first log the browser out of willhaben in the window (confirm with "Abmelden" if asked), since willhaben refuses a login for another account than the browser's; then the login form opens. Afterwards the browser stays logged in to that account.

Once the CLI has the login, the window closes, the page shows the result, and the account is the active one. Each run does one thing: run `willhaben login` again for the next.

`willhaben login <email>` switches to that account directly if it is logged in and its session is valid. Otherwise it opens the login page, where signing in logs the browser out first and fills in the email, so that account logs in rather than the browser's.

The CLI's session is independent of the browser's (an offline session): logging out on willhaben.at doesn't log the CLI out.

```bash
willhaben login partner@example.com  # switch to this account, or log it in
willhaben accounts                   # list logged-in accounts, * marks the active one
willhaben logout partner@example.com # log out an account that isn't active
```

::: info
For a login, the browser asks whether sso.willhaben.at may open the CLI's URL handler: that is how the login gets back to the CLI. Allow it always for sso.willhaben.at to skip the question next time.
:::

If the URL handler can't be registered, the login page links the willhaben login instead (after a browser logout, if another account than the browser's is meant), and you paste the code from the callback URL into the page.

## Example

```bash
willhaben login
# Opening the login page in your browser...
# ✔ Logged in successfully!
# Active account: me@example.com
```

## Token Storage

Tokens are stored per account in `~/.willhaben/config.json`:
- **Access Token**: Used for API requests, expires in ~1 hour
- **Refresh Token**: Used to obtain new access tokens automatically

::: info
The CLI automatically refreshes tokens when they expire. You only need to login again if the refresh token expires or is revoked.
:::

## Errors

| Error | Solution |
|-------|----------|
| Browser didn't open | Open the URL manually from the terminal output |
| Authorization timeout | Try again, ensure you complete login within 5 minutes |
| Invalid credentials | Check your willhaben username and password |
| Port 8377 is in use | Another `willhaben login` is still waiting: finish or cancel it first |
