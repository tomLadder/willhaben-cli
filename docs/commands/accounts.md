# accounts

List the logged-in accounts. `*` marks the active one, which all other commands use.

## Usage

```bash
willhaben accounts [--json]
```

## Example

```bash
willhaben accounts
# * me@example.com (Me)
#   partner@example.com (Partner)
```

## JSON Output

```bash
willhaben accounts --json
```

```json
[
  { "user": { "id": "12345678", "email": "me@example.com", "name": "Me" }, "active": true },
  { "user": { "id": "87654321", "email": "partner@example.com", "name": "Partner" }, "active": false }
]
```

To switch to another account or log one in, use [`login <email>`](/commands/login); to remove one, [`logout <email>`](/commands/logout).
