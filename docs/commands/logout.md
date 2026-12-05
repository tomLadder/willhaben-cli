# logout

Logout from the active account, or from the given one. Other logged-in accounts stay logged in.

## Usage

```bash
willhaben logout [email]
```

## Example

```bash
willhaben logout
# ✔ Logged out me@example.com.
```

## What Happens

1. The account's session at willhaben is ended
2. Its tokens are removed from `~/.willhaben/config.json`, also when willhaben can't be reached
3. If it was the active account, no account is active afterwards, not even if others are still logged in: pick one with [`login <email>`](/commands/login)

## If Not Logged In

```bash
willhaben logout
# You are not logged in.

willhaben logout someone@example.com
# ✖ No account "someone@example.com" is logged in
```

The second exits with code 1.
