import { Command } from "commander";
import chalk from "chalk";
import ora from "ora";
import { checkSession, login, logout, switchAccount } from "../../api/auth.js";
import { getActiveAccount, listAccounts } from "../../store/config.js";

export function registerAuthCommands(program: Command): void {
  program
    .command("login [email]")
    .description("Log in, add or switch accounts; with an email, switch to that account directly")
    .action(async (email?: string) => {
      if (email && (await trySwitch(email))) return;
      await runLogin(email);
    });

  program
    .command("logout [email]")
    .description("Logout from the active account, or from the given one")
    .action(async (email?: string) => {
      const spinner = ora("Logging out...").start();

      const result = await logout(email);

      if (!result.success || !result.data) {
        if (result.error?.code === "NOT_LOGGED_IN") {
          spinner.stop();
          console.log(chalk.yellow("You are not logged in."));
        } else {
          spinner.fail(chalk.red(result.error?.message || "Logout failed"));
          process.exitCode = 1;
        }
        await printAccountsHint();
        return;
      }

      spinner.succeed(chalk.green(`Logged out ${result.data.user.email}.`));
      if (!result.data.sessionEnded) {
        console.log(
          chalk.dim("The session at willhaben couldn't be ended (expired or unreachable); removed locally.")
        );
      }
      if (!(await getActiveAccount())) await printAccountsHint();
    });

  program
    .command("accounts")
    .description("List the logged-in accounts (* marks the active one)")
    .option("--json", "Output as JSON")
    .action(async (opts: { json?: boolean }) => {
      const accounts = await listAccounts();
      if (opts.json) {
        console.log(JSON.stringify(accounts, null, 2));
        return;
      }
      if (accounts.length === 0) {
        console.log(chalk.yellow("No accounts logged in."));
        await printAccountsHint();
        return;
      }
      for (const { user, active } of accounts) {
        const marker = active ? chalk.green("*") : " ";
        const name = user.name ? chalk.dim(` (${user.name})`) : "";
        console.log(`${marker} ${active ? chalk.cyan(user.email) : user.email}${name}`);
      }
      if (!accounts.some((a) => a.active)) {
        console.log(chalk.dim("\nNo account is active. Run `willhaben login <email>` to use one."));
      }
    });

  program
    .command("whoami")
    .description("Show the active account")
    .action(async () => {
      const account = await getActiveAccount();
      if (!account) {
        console.log(chalk.yellow("You are not logged in."));
        await printAccountsHint();
        return;
      }

      console.log(chalk.bold("Logged in as:"));
      console.log(`  Email: ${chalk.cyan(account.user.email)}`);
      console.log(`  ID: ${chalk.dim(account.user.id)}`);
      if (account.user.name) {
        console.log(`  Name: ${account.user.name}`);
      }

      const spinner = ora("Checking session...").start();
      const session = await checkSession(account);
      spinner.stop();
      if (session.state === "valid") {
        const until = session.tokens.refreshExpiresAt
          ? ` (renews automatically, idle timeout ${new Date(session.tokens.refreshExpiresAt).toLocaleString()})`
          : "";
        console.log(`  Session: ${chalk.green("active")}${chalk.dim(until)}`);
      } else if (session.state === "expired") {
        console.log(`  Session: ${chalk.red("expired")}`);
        console.log(chalk.dim("Run `willhaben login` to log in again."));
        process.exitCode = 1;
      } else {
        console.log(`  Session: ${chalk.yellow("unknown")}${chalk.dim(` (${session.error})`)}`);
        process.exitCode = 1;
      }
    });
}

// Switch to a logged-in account; false if the login page is needed (unknown account or expired session)
async function trySwitch(email: string): Promise<boolean> {
  const spinner = ora("Checking session...").start();
  const result = await switchAccount(email);

  if (result.success && result.data) {
    const { user, wasActive } = result.data;
    spinner.succeed(chalk.green(wasActive ? `Already logged in as ${user.email}.` : `Switched to ${user.email}.`));
    return true;
  }
  switch (result.error?.code) {
    case "UNKNOWN_ACCOUNT":
      spinner.info(`${email} isn't logged in yet.`);
      return false;
    case "SESSION_EXPIRED":
      spinner.warn(chalk.yellow(`${result.error.message}.`));
      return false;
    default:
      spinner.fail(chalk.red(result.error?.message || "Switching failed"));
      process.exit(1);
  }
}

// `email` is the account to log in, if given
async function runLogin(email?: string): Promise<void> {
  const spinner = ora("Waiting for the login page...").start();

  const result = await login(email);

  if (result.success && result.data) {
    const { user, action } = result.data;
    spinner.succeed(chalk.green(action === "switch" ? `Switched to ${user.email}.` : "Logged in successfully!"));
    console.log(chalk.dim(`Active account: ${user.email}`));
    if (email && user.email.toLowerCase() !== email.toLowerCase()) {
      console.log(chalk.yellow(`Note: willhaben logged in ${user.email}, not ${email}.`));
    }
    process.exit(0);
  }

  spinner.fail(chalk.red("Login failed"));
  console.error(chalk.red(result.error?.message || "Unknown error occurred"));
  process.exit(1);
}

async function printAccountsHint(): Promise<void> {
  const accounts = await listAccounts();
  if (accounts.length === 0) {
    console.log(chalk.dim("Run `willhaben login` to login."));
    return;
  }
  const emails = accounts.map((a) => a.user.email).join(", ");
  console.log(chalk.dim(`Logged-in accounts: ${emails}. Run \`willhaben login <email>\` to use one.`));
}
