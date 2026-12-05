#!/usr/bin/env node
import { createCLI } from "./cli/index.js";
import { forwardCallback } from "./utils/url-scheme.js";

// Check if invoked as URL handler
const urlCallbackIndex = process.argv.indexOf("--url-callback");
if (urlCallbackIndex !== -1 && process.argv[urlCallbackIndex + 1]) {
  const callbackUrl = process.argv[urlCallbackIndex + 1];

  forwardCallback(callbackUrl).then((success) => process.exit(success ? 0 : 1));
} else {
  // Normal CLI operation
  const program = createCLI();
  program.parse(process.argv);
}
