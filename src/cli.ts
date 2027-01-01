#!/usr/bin/env node

import { resolveWranglerBin } from "./wrangler-bin";
import { exitCodeFor, runForwarded } from "./passthrough";
import path from "node:path";
import { existsSync } from "node:fs";
import chalk, { chalkStderr } from "chalk";
import { getFlagValues, parseArgs, toWranglerDeployArgs } from "./args";
import { loadConfig, resolveEnvConfig } from "./config";
import { startYoloMode } from "./yolo/watch";
import type { DeployParams } from "./yolo/deploy";
import { getCachedAccountId } from "./cache";

// Parse command line arguments
const args = process.argv.slice(2);

// Check if wrangler is installed
function checkWranglerInstalled(): boolean {
	try {
		// Try to resolve wrangler
		require.resolve("wrangler");
		return true;
	} catch {
		return false;
	}
}

// Main CLI logic
async function main() {
	// Display warning that this is NOT the official Wrangler. It goes to
	// stderr so `wrongler ... --json | jq` still gets clean JSON on stdout.
	console.error(chalkStderr.yellow.bold("\n⚠️  WARNING: You are using WRONG-ler, not Wrangler!"));
	console.error(chalkStderr.yellow("   This is an experimental wrapper for fun purposes only."));
	console.error(chalkStderr.yellow("   Looking for the official Cloudflare CLI tool?"));
	console.error(chalkStderr.cyan("   → https://www.npmjs.com/package/wrangler\n"));

	// Check if wrangler is installed
	if (!checkWranglerInstalled()) {
		console.error("Error: wrangler is not installed.");
		console.error("");
		console.error("Wrongler requires wrangler to be installed as a peer dependency.");
		console.error("Install it with: npm install wrangler");
		console.error("");
		process.exit(1);
	}

	// Parse arguments
	const parsed = parseArgs(args);

	// Check if this is a deploy command with --yolo flag
	if (parsed.command === "deploy" && parsed.yolo) {
		// Handle YOLO mode
		await handleYoloMode(parsed);
	} else {
		// Pass through all other commands to wrangler
		await passThroughWrangler(args);
	}
}

// Handle YOLO mode deployment
async function handleYoloMode(parsed: ReturnType<typeof parseArgs>) {
	const projectRoot = process.cwd();

	// Load config from --config, or wrangler.json, wrangler.jsonc or wrangler.toml
	const rawConfig = loadConfig(projectRoot, parsed.config);
	if (!rawConfig) {
		if (parsed.config) {
			console.error(`Error: Config file not found: ${parsed.config}`);
		} else {
			console.error("Error: Could not find a Wrangler config file here or in any parent folder.");
			console.error("");
			console.error("YOLO mode requires wrangler.json, wrangler.jsonc or wrangler.toml.");
		}
		console.error("");
		process.exit(1);
	}
	// What Wrangler will use for --env (name, main, account_id, assets)
	const config = resolveEnvConfig(rawConfig, parsed.env);
	const configFile = path.basename(config.configPath ?? "wrangler.toml");
	// Paths in the config are relative to the config file, like in Wrangler
	const configDir = config.configPath ? path.dirname(config.configPath) : projectRoot;

	// Determine entry point
	const entryPath = parsed.entryPoint
		? path.resolve(projectRoot, parsed.entryPoint)
		: path.resolve(configDir, config.main || "./src/index.ts");
	const entryPoint = path.relative(projectRoot, entryPath) || entryPath;

	// Validate entry point exists
	if (!existsSync(entryPath)) {
		console.error(`Error: Entry point file not found: ${entryPoint}`);
		console.error("");
		console.error("Please ensure the file exists or specify a different entry point:");
		console.error(`  - Update 'main' in ${configFile}`);
		console.error(`  - Or use: wrongler deploy <file> --yolo`);
		console.error("");
		process.exit(1);
	}

	// Determine worker name
	const workerName = parsed.name || config.name;
	if (!workerName) {
		console.error("Error: Worker name not specified.");
		console.error("");
		console.error(`Specify a name with --name or in ${configFile}`);
		console.error("");
		process.exit(1);
	}
	if (parsed.env) {
		console.log(`🎯 Environment "${parsed.env}" → worker ${chalk.bold(workerName)}\n`);
	}

	// Determine account ID (check config, then cache, then prompt)
	let accountId = config.account_id;

	if (!accountId) {
		// Check cache
		accountId = getCachedAccountId();

		if (!accountId) {
			// No account ID in config or cache - fetch and prompt for selection
			console.log(`ℹ️  No account_id found in ${configFile} or cache.`);
			console.log("   Fetching available accounts...\n");

			try {
				const { getAccountsWithLogin, selectAccount } = await import('./account');

				// This will handle login if necessary
				const accounts = await getAccountsWithLogin();

				if (accounts.length === 0) {
					console.error("\n❌ No Cloudflare accounts found.");
					console.error("");
					console.error("Please ensure your Cloudflare account is properly set up.");
					console.error("");
					process.exit(1);
				}

				// Prompt user to select an account
				accountId = await selectAccount(accounts);

				// Cache the selection
				const { setCachedAccountId } = await import('./cache');
				setCachedAccountId(accountId);

				console.log("💾 Account ID cached for future deployments");
				const snippet = configFile.endsWith(".toml")
					? `account_id = "${accountId}"`
					: `"account_id": "${accountId}"`;
				console.log(`   You can also add this to ${configFile}: ${snippet}\n`);
			} catch (error) {
				console.error("\n❌ Error:", error instanceof Error ? error.message : String(error));
				console.error("");
				process.exit(1);
			}
		} else {
			// Account ID found in cache
			console.log(`✓ Using cached account ID: ${accountId}\n`);
		}
	} else {
		// Account ID found in config
		console.log(`✓ Using account ID from ${configFile}: ${accountId}\n`);
	}

	// Static assets ([assets] or legacy Workers Sites) get watched too
	const assets = config.assets as { directory?: string } | undefined;
	const site = config.site as { bucket?: string } | undefined;

	// Build deploy parameters
	const deployParams: DeployParams = {
		config,
		accountId,
		entry: {
			file: entryPath,
			format: "modules",
		},
		rules: config.rules,
		name: workerName,
		env: parsed.env,
		compatibilityDate: parsed.compatibilityDate || config.compatibility_date,
		compatibilityFlags: parsed.compatibilityFlags || config.compatibility_flags,
		legacyAssetPaths: site?.bucket
			? { baseDirectory: path.resolve(configDir, site.bucket) }
			: undefined,
		assetsOptions: assets?.directory
			? { directory: path.resolve(configDir, assets.directory) }
			: undefined,
		vars: config.vars,
		defines: config.define,
		alias: undefined,
		triggers: undefined,
		routes: undefined,
		domains: undefined,
		useServiceEnvironments: undefined,
		jsxFactory: undefined,
		jsxFragment: undefined,
		tsconfig: undefined,
		isWorkersSite: Boolean(site?.bucket),
		minify: parsed.minify,
		outDir: undefined,
		outFile: undefined,
		dryRun: parsed.dryRun,
		noBundle: parsed.noBundle,
		keepVars: undefined,
		logpush: undefined,
		uploadSourceMaps: undefined,
		oldAssetTtl: undefined,
		projectRoot,
		dispatchNamespace: undefined,
		experimentalAutoCreate: false,
		metafile: undefined,
		containersRollout: undefined,
		strict: undefined,
		verbose: parsed.verbose,
		// Re-run exactly what the user typed (minus wrongler's flags), so
		// Wrangler applies --env, --config and every other flag itself
		wranglerArgs: toWranglerDeployArgs(args),
	};

	// Start YOLO mode
	await startYoloMode(deployParams, {
		verbose: parsed.verbose || false,
		debounceMs: 50,
		// The config may live in a parent folder (Wrangler finds it there too)
		projectRoot: configDir,
		// Wrangler writes these on every deploy. Watching them = infinite YOLO.
		ignoredPaths: getFlagValues(args, ["--outdir", "--outfile"]).map((p) =>
			path.resolve(projectRoot, p)
		),
	});
}

// Pass command through to wrangler, and leave the way Wrangler leaves
async function passThroughWrangler(args: string[]) {
	let result: Awaited<ReturnType<typeof runForwarded>>;
	try {
		result = await runForwarded(resolveWranglerBin(), args);
	} catch (error) {
		console.error("Error spawning wrangler:", error);
		process.exit(1);
	}

	// Killed by a signal? Report it the way a shell expects (e.g. 130 for
	// Ctrl+C), instead of the old "exit 0, everything's fine"
	process.exit(exitCodeFor(result.code, result.signal));
}

// Run main
main().catch((error) => {
	console.error("Fatal error:", error);
	process.exit(1);
});
