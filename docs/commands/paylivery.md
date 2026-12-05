# paylivery

Show or set willhaben PayLivery for a listing. PayLivery is willhaben's own payment and shipping service: the buyer pays online and gets buyer protection, the seller downloads a prepaid shipping label after the sale. Shipping is paid by the buyer, the service is free for the seller.

PayLivery is separate from the `Versand` delivery option, which only says that you ship the item yourself. Setting PayLivery adds `Versand` to the listing if it is missing.

## Usage

```bash
willhaben paylivery <id> [options]
```

## Options

| Option | Description |
|--------|-------------|
| `--size <size>` | Offer PayLivery with this parcel size: `XS`, `S`, `M` or `L` |
| `--carrier <carrier>` | Carrier for that size, e.g. `Post`, `Hermes`, `dpd`. Needed if several carriers ship the size |
| `--off` | Stop offering PayLivery |
| `--json` | Output as JSON |

Without `--size` or `--off`, it shows whether PayLivery is on and which sizes, carriers and prices are available.

## Example

```bash
willhaben paylivery 123456789

# PayLivery: off
#
# Available options:
#   XS  Post     € 2.99   max. L 35cm × B 25cm × H 3cm, bis 2kg · Haftung bis € 50
#   S   Post     € 5.70   max. L 100cm × B 60cm × H 60cm, bis 3kg, quaderförmiges Paket · Haftung bis € 510
#   S   dpd      € 3.49   (Höhe + Breite) × 2 + Länge = max. 3m, Länge max. 1,75m, bis 3kg, quaderförmiges Paket · Haftung bis € 520
#   ...

willhaben paylivery 123456789 --size XS
willhaben paylivery 123456789 --size S --carrier dpd
willhaben paylivery 123456789 --off
```

## In a template

[`publish`](/commands/publish) sets it up before the listing goes live:

```json
{
  "paylivery": { "size": "XS" }
}
```

## Requires Authentication

You must be logged in to use this command.
