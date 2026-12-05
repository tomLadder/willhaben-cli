import { Command } from "commander";
import chalk from "chalk";
import ora from "ora";
import { isAuthenticated } from "../../store/config.js";
import { getListingDelivery, updateListing } from "../../api/listings.js";
import {
  PARCEL_SIZES,
  applyPayLiveryChoice,
  getPossiblePayLiveryOptions,
  getSelectedPayLiveryOptions,
  setPayLiveryOption,
  type ParcelSize,
  type PayLiveryOption,
} from "../../api/paylivery.js";

function formatOption(option: PayLiveryOption): string {
  return `${chalk.cyan(option.size.padEnd(3))} ${option.carrier.padEnd(8)} ${chalk.green(`€ ${option.price.toFixed(2)}`.padEnd(8))} ${chalk.dim(`${option.description} · ${option.insurance}`)}`;
}

function fail(spinner: ReturnType<typeof ora>, message: string, detail?: string): never {
  spinner.fail(chalk.red(message));
  if (detail) console.error(chalk.red(detail));
  process.exit(1);
}

export function registerPayLiveryCommands(program: Command): void {
  program
    .command("paylivery <id>")
    .description("Show or set willhaben PayLivery (payment and shipping through willhaben) for a listing")
    .option("--size <size>", `Offer PayLivery with this parcel size (${PARCEL_SIZES.join(", ")})`)
    .option("--carrier <carrier>", "Carrier for the parcel size, if several ship it (e.g. Post, Hermes, dpd)")
    .option("--off", "Stop offering PayLivery")
    .option("--json", "Output as JSON")
    .action(async (id: string, opts) => {
      if (!(await isAuthenticated())) {
        console.log(chalk.red("You must be logged in to use this command."));
        console.log(chalk.dim("Run `willhaben login` to login."));
        process.exit(1);
      }

      if (opts.off && opts.size) {
        console.error(chalk.red("Use either --size or --off, not both."));
        process.exit(1);
      }
      if (opts.carrier && !opts.size) {
        console.error(chalk.red("--carrier needs --size."));
        process.exit(1);
      }
      const size = opts.size?.toUpperCase() as ParcelSize | undefined;
      if (size && !PARCEL_SIZES.includes(size)) {
        console.error(chalk.red(`Invalid size "${opts.size}" (use ${PARCEL_SIZES.join(", ")})`));
        process.exit(1);
      }

      if (opts.off) {
        const spinner = ora("Turning PayLivery off...").start();
        const result = await setPayLiveryOption(id, null);
        if (!result.success) fail(spinner, "Failed to turn PayLivery off", result.error?.message);
        spinner.succeed(chalk.green("PayLivery is off for this listing."));
        return;
      }

      if (size) {
        const spinner = ora("Setting up PayLivery...").start();

        // PayLivery is a way of shipping, so the listing has to offer "Versand"
        const delivery = await getListingDelivery(id);
        if (!delivery.success || !delivery.data) fail(spinner, "Failed to read the listing", delivery.error?.message);
        if (!delivery.data.includes("Versand")) {
          const updated = await updateListing(id, { delivery: [...delivery.data, "Versand"] });
          if (!updated.success) fail(spinner, "Failed to add Versand to the listing", updated.error?.message);
        }

        const result = await applyPayLiveryChoice(id, { size, carrier: opts.carrier });
        if (!result.success || !result.data) fail(spinner, "Failed to set up PayLivery", result.error?.message);

        spinner.succeed(chalk.green("PayLivery is on for this listing."));
        if (opts.json) {
          console.log(JSON.stringify(result.data, null, 2));
        } else {
          console.log(`  ${formatOption(result.data)}`);
        }
        return;
      }

      const spinner = ora("Fetching PayLivery options...").start();
      const [selected, possible] = await Promise.all([
        getSelectedPayLiveryOptions(id),
        getPossiblePayLiveryOptions(id),
      ]);
      if (!selected.success || !selected.data) fail(spinner, "Failed to fetch PayLivery settings", selected.error?.message);
      if (!possible.success || !possible.data) fail(spinner, "Failed to fetch PayLivery options", possible.error?.message);
      spinner.stop();

      if (opts.json) {
        console.log(JSON.stringify({ selected: selected.data, options: possible.data }, null, 2));
        return;
      }

      console.log(chalk.bold("PayLivery: ") + (selected.data.length > 0 ? chalk.green("on") : chalk.yellow("off")));
      for (const option of selected.data) {
        console.log(`  ${formatOption(option)}`);
      }
      console.log(chalk.bold("\nAvailable options:"));
      for (const option of possible.data) {
        console.log(`  ${formatOption(option)}`);
      }
      console.log(chalk.dim(`\nSet one with \`willhaben paylivery ${id} --size <size> [--carrier <carrier>]\`, or in a template: "paylivery": { "size": "XS" }`));
    });
}
