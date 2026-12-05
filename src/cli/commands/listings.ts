import { Command, InvalidArgumentError } from "commander";
import chalk from "chalk";
import ora from "ora";
import { readFile } from "fs/promises";
import { dirname, resolve } from "path";
import prompts from "prompts";
import {
  listMyListings,
  getListing,
  createListing,
  updateListing,
  deleteListing,
  republishListing,
  activateListing,
  deactivateListing,
  markListingSold,
  markListingReserved,
  unreserveListing,
  uploadImage,
  uploadImages,
  getImages,
  deleteImage,
  deleteAllImages,
  type PublishListingOptions,
  type ListingUpdates,
} from "../../api/listings.js";
import { isAuthenticated, getConfigValue, getJwtUserInfo } from "../../store/config.js";
import { resolveLocation } from "../../api/locations.js";
import { getCachedListing } from "../../store/listings.js";
import type { ListingTemplate, Listing } from "../../types/index.js";

async function requireAuth(): Promise<void> {
  if (!(await isAuthenticated())) {
    console.log(chalk.red("You must be logged in to use this command."));
    console.log(chalk.dim("Run `willhaben login` to login."));
    process.exit(1);
  }
}

// Parses a repeatable `CODE=value1,value2` option into code -> values
function collectAttribute(
  option: string,
  previous: Record<string, string[]> = {}
): Record<string, string[]> {
  const separator = option.indexOf("=");
  if (separator < 1) {
    throw new InvalidArgumentError(`Expected CODE=VALUE, got "${option}".`);
  }
  const code = option.slice(0, separator);
  const values = option.slice(separator + 1).split(",").map((v) => v.trim()).filter(Boolean);
  return { ...previous, [code]: values };
}

function formatListing(listing: Listing, verbose = false): void {
  console.log(`${chalk.bold(listing.title)}`);
  console.log(`  ID: ${chalk.dim(listing.id)}`);
  console.log(`  Price: ${chalk.green(`${listing.price} ${listing.currency}`)}`);
  console.log(`  Status: ${formatStatus(listing.status)}`);
  console.log(`  Category: ${listing.category}`);

  if (verbose) {
    console.log(`  Description: ${listing.description.slice(0, 100)}...`);
    if (listing.location?.city) {
      console.log(`  Location: ${listing.location.city}`);
    }
    console.log(`  Created: ${new Date(listing.createdAt).toLocaleDateString()}`);
    if (listing.expiresAt) {
      console.log(`  Expires: ${new Date(listing.expiresAt).toLocaleDateString()}`);
    }
    console.log(`  Images: ${listing.images.length}`);
  }
}

function formatStatus(status: Listing["status"]): string {
  switch (status) {
    case "active":
      return chalk.green(status);
    case "draft":
    case "pending":
    case "inactive":
      return chalk.yellow(status);
    case "expired":
    case "rejected":
      return chalk.red(status);
    case "sold":
    case "deleted":
      return chalk.dim(status);
    default:
      return status;
  }
}

async function outputResult<T>(data: T): Promise<void> {
  const format = await getConfigValue("outputFormat");
  if (format === "json") {
    console.log(JSON.stringify(data, null, 2));
  }
}

export function registerListingCommands(program: Command): void {
  program
    .command("list")
    .description("List all your listings")
    .option("-p, --page <number>", "Page number", "1")
    .option("-s, --size <number>", "Page size", "20")
    .option("--json", "Output as JSON")
    .action(async (opts) => {
      await requireAuth();

      const spinner = ora("Fetching listings...").start();

      const result = await listMyListings(
        parseInt(opts.page),
        parseInt(opts.size)
      );

      if (result.success && result.data) {
        spinner.stop();

        if (opts.json) {
          console.log(JSON.stringify(result.data, null, 2));
          return;
        }

        if (result.data.listings.length === 0) {
          console.log(chalk.yellow("No listings found."));
          return;
        }

        console.log(
          chalk.bold(`Your listings (${result.data.total} total):\n`)
        );
        for (const listing of result.data.listings) {
          formatListing(listing);
          console.log();
        }

        await outputResult(result.data);
      } else {
        spinner.fail(chalk.red("Failed to fetch listings"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
      }
    });

  program
    .command("get <id>")
    .description("Get details of a listing (yours or any public one)")
    .option("--json", "Output as JSON")
    .option("--cached", "Use cached data if available")
    .action(async (id: string, opts) => {
      // Try cache first if requested
      if (opts.cached) {
        const cached = await getCachedListing(id);
        if (cached) {
          if (opts.json) {
            console.log(JSON.stringify(cached, null, 2));
          } else {
            formatListing(cached, true);
          }
          return;
        }
      }

      const spinner = ora("Fetching listing...").start();

      const result = await getListing(id);

      if (result.success && result.data) {
        spinner.stop();

        if (opts.json) {
          console.log(JSON.stringify(result.data, null, 2));
        } else {
          formatListing(result.data, true);
        }
      } else {
        spinner.fail(chalk.red("Failed to fetch listing"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
      }
    });

  program
    .command("publish <file>")
    .description("Publish a new listing from a JSON template file")
    .option("--json", "Output as JSON")
    .option("--draft", "Save as draft without publishing (put it live later with `activate`)")
    .action(async (file: string, opts) => {
      await requireAuth();

      // Get user info from JWT
      const userInfo = await getJwtUserInfo();
      if (!userInfo) {
        console.error(chalk.red("Failed to get user info from token. Try logging in again."));
        process.exit(1);
      }

      // Read and parse template file
      let template: ListingTemplate;
      try {
        const content = await readFile(file, "utf-8");
        template = JSON.parse(content);
      } catch (err) {
        console.error(chalk.red(`Failed to read template file: ${file}`));
        if (err instanceof Error) {
          console.error(chalk.dim(err.message));
        }
        process.exit(1);
      }

      // Validate required fields
      const requiredFields = ["title", "description", "price", "categoryPath", "postCode"];
      const missing = requiredFields.filter((f) => !(f in template) || template[f as keyof ListingTemplate] === undefined);
      if (missing.length > 0) {
        console.error(chalk.red(`Template missing required fields: ${missing.join(", ")}`));
        console.error(chalk.dim("\nExample template:"));
        console.error(chalk.dim(JSON.stringify({
          title: "My Item",
          description: "Item description",
          price: 10,
          postCode: "8010",
          location: "Jakomini",
          categoryPath: ["BOOKSFILMANDMUSIC", "NON_FICTION_BOOKS"],
          condition: "gebraucht",
          delivery: ["PICKUP", "Versand"]
        }, null, 2)));
        process.exit(1);
      }

      // Image paths are relative to the template file; check them before creating anything
      const imagePaths = (template.images ?? []).map((image) => resolve(dirname(file), image));
      for (const imagePath of imagePaths) {
        if (!(await Bun.file(imagePath).exists())) {
          console.error(chalk.red(`Image not found: ${imagePath}`));
          process.exit(1);
        }
        if (!/\.(jpe?g|png|gif|webp)$/i.test(imagePath)) {
          console.error(chalk.red(`Unsupported image type: ${imagePath} (use jpg, png, gif or webp)`));
          process.exit(1);
        }
      }

      const spinner = ora(opts.draft ? "Saving draft..." : "Publishing listing...").start();

      let locationId = template.locationId;
      let location = template.location;
      if (locationId === undefined || location === undefined) {
        spinner.text = "Resolving location...";
        const resolved = await resolveLocation(template.postCode, template.location, template.locationId);
        if (!resolved.success || !resolved.data) {
          spinner.fail(chalk.red("Failed to resolve location"));
          console.error(chalk.red(resolved.error?.message || "Unknown error occurred"));
          console.error(chalk.dim(`Run \`willhaben locations ${template.postCode}\` to see the options.`));
          process.exit(1);
        }
        locationId ??= resolved.data.id;
        location ??= resolved.data.description;
        spinner.text = opts.draft ? "Saving draft..." : "Publishing listing...";
      }

      const publishOptions: PublishListingOptions = {
        title: template.title,
        description: template.description,
        price: template.price,
        postCode: template.postCode,
        locationId,
        location,
        street: template.street,
        categoryPath: template.categoryPath,
        condition: template.condition,
        delivery: template.delivery,
        firstName: template.contactInfo?.name,
        attributes: template.attributes,
        skipValidation: template.skipValidation,
        images: imagePaths,
        draft: opts.draft,
      };

      const result = await createListing(publishOptions, userInfo);

      if (result.success && result.data) {
        spinner.succeed(
          chalk.green(opts.draft ? "Draft saved, not published yet." : "Listing published successfully!")
        );

        if (opts.json) {
          console.log(JSON.stringify(result.data, null, 2));
        } else {
          console.log(`  ID: ${chalk.cyan(result.data.id)}`);
          console.log(`  Title: ${result.data.title}`);
          console.log(`  Price: ${chalk.green(`€ ${result.data.price}`)}`);
          console.log(`  Images: ${result.data.images.length}`);
          if (opts.draft) {
            console.log(chalk.dim(`\nCheck it in the willhaben app, then run \`willhaben activate ${result.data.id}\` to put it live.`));
          }
        }
      } else {
        spinner.fail(chalk.red(opts.draft ? "Failed to save draft" : "Failed to publish listing"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  program
    .command("update <id>")
    .description("Update an existing listing")
    .option("--title <title>", "New title")
    .option("--description <description>", "New description")
    .option("--price <price>", "New price")
    .option("--category <codes...>", "Move to another category (path codes, see `categories`)")
    .option(
      "--attribute <code=values>",
      "Set an attribute, comma-separate several values; an empty value removes it (repeatable)",
      collectAttribute
    )
    .option("--json", "Output as JSON")
    .action(async (id: string, opts) => {
      await requireAuth();

      const updates: ListingUpdates = {};
      if (opts.title) updates.title = opts.title;
      if (opts.description) updates.description = opts.description;
      if (opts.price) updates.price = parseFloat(opts.price);
      if (opts.category) updates.categoryPath = opts.category;
      if (opts.attribute) updates.attributes = opts.attribute;

      if (Object.keys(updates).length === 0) {
        console.error(
          chalk.red("No updates provided. Use --title, --description, --price, --category or --attribute")
        );
        process.exit(1);
      }

      const spinner = ora("Updating listing...").start();

      const result = await updateListing(id, updates);

      if (result.success && result.data) {
        spinner.succeed(chalk.green("Listing updated successfully!"));

        if (opts.json) {
          console.log(JSON.stringify(result.data, null, 2));
        } else {
          formatListing(result.data);
          if (updates.categoryPath || updates.attributes) {
            console.log(chalk.bold("Attributes:"));
            for (const { name, values } of result.data.attributes) {
              console.log(`  ${chalk.cyan(name)}: ${values.join(", ")}`);
            }
          }
        }
      } else {
        spinner.fail(chalk.red("Failed to update listing"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        if (result.error?.code === "VALIDATION_ERROR") {
          console.error(chalk.dim("See `willhaben categories info <path...>` for the category's attributes."));
        }
        process.exit(1);
      }
    });

  program
    .command("delete <id>")
    .description("Delete a listing")
    .option("-f, --force", "Skip confirmation")
    .action(async (id: string, opts) => {
      await requireAuth();

      if (!opts.force) {
        const { confirm } = await prompts({
          type: "confirm",
          name: "confirm",
          message: `Are you sure you want to delete listing ${id}?`,
          initial: false,
        });
        if (!confirm) {
          console.log(chalk.yellow("Cancelled."));
          return;
        }
      }

      const spinner = ora("Deleting listing...").start();

      const result = await deleteListing(id);

      if (result.success) {
        spinner.succeed(chalk.green("Listing deleted successfully!"));
      } else {
        spinner.fail(chalk.red("Failed to delete listing"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  program
    .command("republish <id>")
    .description("Republish an expired listing")
    .option("--json", "Output as JSON")
    .action(async (id: string, opts) => {
      await requireAuth();

      const spinner = ora("Republishing listing...").start();

      const result = await republishListing(id);

      if (result.success && result.data) {
        spinner.succeed(chalk.green("Listing republished successfully!"));

        if (opts.json) {
          console.log(JSON.stringify(result.data, null, 2));
        } else {
          formatListing(result.data);
        }
      } else {
        spinner.fail(chalk.red("Failed to republish listing"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  program
    .command("activate <id>")
    .description("Put a draft live")
    .action(async (id: string) => {
      await requireAuth();

      const spinner = ora("Publishing listing...").start();

      const result = await activateListing(id);

      if (result.success) {
        spinner.succeed(chalk.green("Listing published successfully!"));
      } else {
        spinner.fail(chalk.red("Failed to publish listing"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  program
    .command("deactivate <id>")
    .description("Deactivate a listing (take offline)")
    .action(async (id: string) => {
      await requireAuth();

      const spinner = ora("Deactivating listing...").start();

      const result = await deactivateListing(id);

      if (result.success) {
        spinner.succeed(chalk.green("Listing deactivated successfully!"));
      } else {
        spinner.fail(chalk.red("Failed to deactivate listing"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  program
    .command("reserve <id>")
    .description("Mark a listing as reserved")
    .action(async (id: string) => {
      await requireAuth();

      const spinner = ora("Marking as reserved...").start();

      const result = await markListingReserved(id);

      if (result.success) {
        spinner.succeed(chalk.green("Listing marked as reserved!"));
      } else {
        spinner.fail(chalk.red("Failed to mark listing as reserved"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  program
    .command("unreserve <id>")
    .description("Remove reserved status from a listing")
    .action(async (id: string) => {
      await requireAuth();

      const spinner = ora("Removing reservation...").start();

      const result = await unreserveListing(id);

      if (result.success) {
        spinner.succeed(chalk.green("Reservation removed!"));
      } else {
        spinner.fail(chalk.red("Failed to remove reservation"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  program
    .command("sold <id>")
    .description("Mark a listing as sold")
    .action(async (id: string) => {
      await requireAuth();

      const spinner = ora("Marking as sold...").start();

      const result = await markListingSold(id);

      if (result.success) {
        spinner.succeed(chalk.green("Listing marked as sold!"));
      } else {
        spinner.fail(chalk.red("Failed to mark listing as sold"));
        console.error(
          chalk.red(result.error?.message || "Unknown error occurred")
        );
        process.exit(1);
      }
    });

  // Image commands
  program
    .command("images <id>")
    .description("List images for a listing")
    .option("--json", "Output as JSON")
    .action(async (id: string, opts) => {
      await requireAuth();

      const spinner = ora("Fetching images...").start();

      const result = await getImages(id);

      if (result.success && result.data) {
        spinner.stop();

        if (opts.json) {
          console.log(JSON.stringify(result.data, null, 2));
          return;
        }

        if (result.data.advertImage.length === 0) {
          console.log(chalk.yellow("No images found for this listing."));
          return;
        }

        console.log(chalk.bold(`\nImages for listing ${id}:\n`));
        for (const img of result.data.advertImage) {
          console.log(`  ${chalk.cyan(`#${img.id}`)} - ${img.referenceImageUrl}`);
        }
        console.log();
      } else {
        spinner.fail(chalk.red("Failed to fetch images"));
        console.error(chalk.red(result.error?.message || "Unknown error"));
        process.exit(1);
      }
    });

  program
    .command("upload-image <id> <image...>")
    .description("Upload one or more images to a listing")
    .action(async (id: string, imagePaths: string[]) => {
      await requireAuth();

      const spinner = ora(`Uploading ${imagePaths.length} image(s)...`).start();

      const result = await uploadImages(id, imagePaths);

      if (result.success && result.data) {
        spinner.succeed(chalk.green(`Successfully uploaded ${result.data.advertImage.length} image(s)!`));
        for (const img of result.data.advertImage) {
          console.log(`  ${chalk.cyan(`#${img.id}`)} - ${img.thumbnailImageUrl}`);
        }
      } else {
        spinner.fail(chalk.red("Failed to upload image(s)"));
        console.error(chalk.red(result.error?.message || "Unknown error"));
        process.exit(1);
      }
    });

  program
    .command("delete-image <id> <imageId>")
    .description("Delete an image from a listing")
    .action(async (id: string, imageId: string) => {
      await requireAuth();

      const spinner = ora("Deleting image...").start();

      const result = await deleteImage(id, parseInt(imageId));

      if (result.success) {
        spinner.succeed(chalk.green("Image deleted!"));
      } else {
        spinner.fail(chalk.red("Failed to delete image"));
        console.error(chalk.red(result.error?.message || "Unknown error"));
        process.exit(1);
      }
    });

  program
    .command("clear-images <id>")
    .description("Delete all images from a listing")
    .action(async (id: string) => {
      await requireAuth();

      const spinner = ora("Deleting all images...").start();

      const result = await deleteAllImages(id);

      if (result.success) {
        spinner.succeed(chalk.green("All images deleted!"));
      } else {
        spinner.fail(chalk.red("Failed to delete images"));
        console.error(chalk.red(result.error?.message || "Unknown error"));
        process.exit(1);
      }
    });
}
