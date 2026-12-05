# update

Update properties of an existing listing.

## Usage

```bash
willhaben update <id> [options]
```

## Arguments

| Argument | Description |
|----------|-------------|
| `<id>` | Listing ID |

## Options

| Option | Description |
|--------|-------------|
| `--price <amount>` | New price in EUR |
| `--title <text>` | New title |
| `--description <text>` | New description |
| `--category <codes...>` | Move the listing to another category (path codes, see `willhaben categories`) |
| `--attribute <code=values>` | Set an attribute; several values comma-separated, an empty value removes it. Repeatable |
| `--json` | Output as JSON |

## Examples

### Update Price

```bash
willhaben update 123456789 --price 99.99
# Listing updated successfully
```

### Update Title

```bash
willhaben update 123456789 --title "iPhone 14 Pro - PRICE DROP!"
# Listing updated successfully
```

### Update Multiple Fields

```bash
willhaben update 123456789 --title "New Title" --price 149
# Listing updated successfully
```

### Category and Attributes

`willhaben categories info <path...>` lists a category's attributes and the value codes they accept.

```bash
# Move a book to Comics and set the age
willhaben update 123456789 --category BOOKSFILMANDMUSIC KIDS_TEENS_BOOKS COMICS --attribute AGE=FROM_10_YEARS

# Change the condition, or remove an optional attribute
willhaben update 123456789 --attribute Zustand=MintCondition
willhaben update 123456789 --attribute AGE=
```

The listing's other attributes are kept. Attributes the new category doesn't have are dropped. The update is refused if a required attribute of the category is missing, or if `--attribute` names one the category doesn't have.

willhaben refuses a second category change of the same listing within a few seconds ("Nicht erlaubte Kategorieänderung"); wait briefly and retry.

## JSON Output

```bash
willhaben update 123456789 --price 99 --json
```

```json
{
  "success": true,
  "id": 123456789,
  "updated": {
    "price": 99
  }
}
```

## Requires Authentication

You must be logged in to use this command.
