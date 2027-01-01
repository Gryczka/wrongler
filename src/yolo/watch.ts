import path from "node:path";
import * as readline from "node:readline";
import type { ChildProcess } from "node:child_process";
import type { FSWatcher } from "chokidar";
import { watch } from "chokidar";
import { logger } from "../logger";
import { debounce } from "../utils/debounce";
import deploy, { type DeployParams } from "./deploy";
import { YoloOutputFormatter, type DeploymentStats } from "./output-formatter";

interface WatchOptions {
	verbose: boolean;
	debounceMs?: number;
	/** Where the project lives (the config file's folder). Defaults to cwd. */
	projectRoot?: string;
	/** Paths Wrangler writes on each deploy (--outdir/--outfile), never watched */
	ignoredPaths?: string[];
}

/**
 * Starts YOLO mode - watches for file changes and automatically redeploys
 */
export async function startYoloMode(
	deployParams: DeployParams,
	options: WatchOptions
): Promise<void> {
	const formatter = new YoloOutputFormatter(options.verbose);
	const debounceMs = options.debounceMs ?? 50;

	// Determine which files to watch
	const watchPaths = getWatchPaths(deployParams);

	formatter.formatInitialDeploy();
	if (!options.verbose) {
		formatter.formatWatchInfo(watchPaths);
	}

	let watcher: FSWatcher | null = null;
	let isDeploying = false;
	let pendingDeploy = false;
	const stats: DeploymentStats = {
		successful: 0,
		failed: 0,
		totalTime: 0,
	};

	// Track if this is the first deployment
	let isFirstDeploy = true;

	// The `wrangler deploy` that's running right now, if any
	let activeChild: ChildProcess | null = null;
	let activeDeploy: Promise<void> | null = null;
	let shuttingDown = false;
	let stopSignal: NodeJS.Signals = "SIGINT";

	/**
	 * Performs a deployment
	 */
	const performDeploy = (changedPath?: string): Promise<void> => {
		// Quitting? Don't start anything new
		if (shuttingDown) {
			return Promise.resolve();
		}
		// If already deploying, mark that we need another deploy after this one
		if (isDeploying) {
			pendingDeploy = true;
			return activeDeploy ?? Promise.resolve();
		}

		activeDeploy = runDeploy(changedPath);
		return activeDeploy;
	};

	const runDeploy = async (changedPath?: string) => {
		isDeploying = true;
		pendingDeploy = false;

		const startTime = Date.now();

		try {
			formatter.formatDeployStart(
				changedPath
					? {
							path: path.relative(process.cwd(), changedPath),
							type: "change",
					  }
					: undefined
			);

			const result = await deploy(deployParams, {
				onSpawn: (child) => {
					activeChild = child;
				},
			});

			const duration = Date.now() - startTime;

			// Get the worker URL from targets if available
			const workerUrl = result.targets?.[0];

			formatter.formatDeploySuccess({
				success: true,
				versionId: result.versionId ?? undefined,
				workerUrl,
				targets: result.targets?.map((url: string) => ({ name: "worker", url })),
				duration,
			});

			// Update stats
			stats.successful++;
			stats.totalTime += duration;
			stats.lastDeployTime = new Date();

			// Mark first deploy as complete
			if (isFirstDeploy) {
				isFirstDeploy = false;
			}
		} catch (error) {
			const duration = Date.now() - startTime;

			// We stopped it ourselves on the way out: not a failed deploy
			if (shuttingDown) {
				formatter.formatDeployCancelled(stopSignal);
				return;
			}

			formatter.formatDeployError(
				error instanceof Error ? error : new Error(String(error))
			);

			// Update stats
			stats.failed++;
			stats.totalTime += duration;
			stats.lastDeployTime = new Date();

			// Don't exit - stay in watch mode
		} finally {
			isDeploying = false;
			activeChild = null;
			activeDeploy = null;

			// If another change happened during deployment, trigger another deploy
			if (pendingDeploy && !shuttingDown) {
				void debouncedDeploy();
			}
		}
	};

	// Debounced deploy function
	const debouncedDeploy = debounce(() => {
		void performDeploy();
	}, debounceMs);

	// Function to setup keyboard shortcuts
	const setupKeyboardShortcuts = () => {
		if (process.stdin.isTTY) {
			readline.emitKeypressEvents(process.stdin);
			if (process.stdin.setRawMode) {
				process.stdin.setRawMode(true);
			}

			process.stdin.on("keypress", (_str, key) => {
				if (key.ctrl && key.name === "c") {
					// Raw mode swallows Ctrl+C, so it never reaches Wrangler as a
					// signal: shutdown() passes it on
					void shutdown("SIGINT");
					return;
				}

				switch (key.name) {
					case "r":
						console.log("\n⚡ Manual deployment triggered...\n");
						void performDeploy();
						break;

					case "c":
						console.clear();
						formatter.formatInitialDeploy();
						break;

					case "s":
						formatter.formatStats(stats);
						break;

					case "h":
					case "?":
						formatter.formatHelp();
						break;

					case "q":
						void shutdown("SIGINT");
						break;
				}
			});
		}
	};

	/**
	 * Graceful shutdown. A deploy that's still running gets the same signal
	 * and we wait for it, instead of exiting and leaving `wrangler deploy`
	 * running on its own. A second Ctrl+C stops waiting.
	 */
	const shutdown = async (signal: NodeJS.Signals) => {
		if (shuttingDown) {
			// Impatient? Fair. Pull the plug.
			if (activeChild && activeChild.exitCode === null && activeChild.signalCode === null) {
				activeChild.kill("SIGKILL");
			}
			process.exit(1);
		}
		shuttingDown = true;
		stopSignal = signal;

		if (watcher) {
			await watcher.close();
			watcher = null;
		}

		if (activeDeploy) {
			if (activeChild && activeChild.exitCode === null && activeChild.signalCode === null) {
				console.log(`\n🛑 Stopping the deploy in progress (press Ctrl+C again to force)...`);
				activeChild.kill(signal);
			}
			await activeDeploy;
		}

		formatter.formatExitMessage(stats);
		process.exit(0);
	};

	// Installed before the first deploy, so even that one isn't orphaned
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
		process.on(signal, () => {
			void shutdown(signal);
		});
	}

	// Perform initial deployment
	console.log("⚡ Running initial deployment...\n");
	await performDeploy();

	// Asked to quit during the initial deploy? shutdown() takes it from here
	if (shuttingDown) {
		await new Promise(() => {});
	}

	// Setup keyboard shortcuts AFTER initial deployment
	// This prevents stdin conflicts with wrangler's interactive prompts
	setupKeyboardShortcuts();

	// Set up file watcher
	watcher = watch(watchPaths, {
		ignored: [
			// chokidar v4 dropped glob support, so match directory names ourselves
			createIgnoreMatcher(options.projectRoot ?? process.cwd(), {
				watchedDirs: getAssetDirs(deployParams),
				ignoredPaths: options.ignoredPaths,
			}),
			// Additional patterns to catch build artifacts
			(filePath: string) => {
				// Ignore any path containing .wrangler directory
				return filePath.includes("/.wrangler/") || filePath.includes("\\.wrangler\\");
			},
		],
		persistent: true,
		ignoreInitial: true,
		awaitWriteFinish: {
			stabilityThreshold: 100,
			pollInterval: 100,
		},
	});

	watcher.on("change", (filePath: string) => {
		// Double-check we're not processing .wrangler files
		if (filePath.includes(".wrangler")) {
			return;
		}

		// In verbose mode, don't show file changes during deployment
		// as it clutters the output
		if (!isDeploying || !options.verbose) {
			formatter.formatFileChange({
				path: path.relative(process.cwd(), filePath),
				type: "change",
			});
		}
		debouncedDeploy();
	});

	watcher.on("add", (filePath: string) => {
		// Double-check we're not processing .wrangler files
		if (filePath.includes(".wrangler")) {
			return;
		}

		formatter.formatFileChange({
			path: path.relative(process.cwd(), filePath),
			type: "add",
		});
		debouncedDeploy();
	});

	watcher.on("unlink", (filePath: string) => {
		// Double-check we're not processing .wrangler files
		if (filePath.includes(".wrangler")) {
			return;
		}

		formatter.formatFileChange({
			path: path.relative(process.cwd(), filePath),
			type: "unlink",
		});
		debouncedDeploy();
	});

	watcher.on("error", (err: unknown) => {
		const error = err instanceof Error ? err : new Error(String(err));
		logger.error("File watcher error:", error);
	});

	// Keep the process alive
	await new Promise(() => {
		// This promise never resolves - we stay in watch mode until interrupted
	});
}

/** Dependency, VCS and state directories YOLO mode never watches, anywhere */
const ALWAYS_IGNORED_DIRS = new Set(["node_modules", ".git", ".wrangler"]);

/** Dependency, VCS, build output and state directories YOLO mode never watches */
const IGNORED_DIRS = new Set([...ALWAYS_IGNORED_DIRS, "dist", "build"]);

export interface IgnoreMatcherOptions {
	/**
	 * Folders you asked for by name (assets.directory, a Workers Sites
	 * bucket). Inside them only node_modules, .git and .wrangler are skipped,
	 * so `assets.directory = "./dist"` actually gets watched.
	 */
	watchedDirs?: string[];
	/** Files or folders Wrangler writes on every deploy (--outdir, --outfile) */
	ignoredPaths?: string[];
}

function isInside(parent: string, child: string): string | null {
	const relative = path.relative(parent, child);
	if (relative.startsWith("..") || path.isAbsolute(relative)) {
		return null;
	}
	return relative;
}

function hasSegment(relative: string, dirs: Set<string>): boolean {
	return relative !== "" && relative.split(/[\\/]/).some((segment) => dirs.has(segment));
}

/**
 * Ignore rule for the watcher: skips anything inside one of IGNORED_DIRS.
 * Only path segments below the project root are checked, so a project that
 * itself lives under a folder named "build" or "dist" still gets watched.
 */
export function createIgnoreMatcher(
	projectRoot: string,
	options: IgnoreMatcherOptions = {}
): (filePath: string) => boolean {
	const watchedDirs = (options.watchedDirs ?? []).map((dir) => path.resolve(projectRoot, dir));
	const ignoredPaths = (options.ignoredPaths ?? []).map((p) => path.resolve(projectRoot, p));

	return (filePath: string) => {
		const absolute = path.resolve(projectRoot, filePath);

		// Wrangler's own output: redeploying because we deployed is a loop
		if (ignoredPaths.some((ignoredPath) => isInside(ignoredPath, absolute) !== null)) {
			return true;
		}

		// Inside a folder you configured: it's watched, even if it's called dist
		for (const dir of watchedDirs) {
			const relative = isInside(dir, absolute);
			if (relative !== null) {
				return hasSegment(relative, ALWAYS_IGNORED_DIRS);
			}
		}

		const relative = isInside(projectRoot, absolute);
		if (relative === null) {
			return false;
		}
		return hasSegment(relative, IGNORED_DIRS);
	};
}

/** The static asset folders from the config (already absolute paths) */
function getAssetDirs(deployParams: DeployParams): string[] {
	const dirs: string[] = [];
	if (deployParams.assetsOptions?.directory) {
		dirs.push(deployParams.assetsOptions.directory);
	}
	if (deployParams.legacyAssetPaths?.baseDirectory) {
		dirs.push(deployParams.legacyAssetPaths.baseDirectory);
	}
	return dirs;
}

/**
 * Determines which files/directories to watch based on deployment configuration
 */
function getWatchPaths(deployParams: DeployParams): string[] {
	const paths: string[] = [];

	// Watch the config file if it exists
	if (deployParams.config.configPath) {
		paths.push(deployParams.config.configPath);
	}

	// Watch the entry point file
	if (deployParams.entry.file) {
		paths.push(deployParams.entry.file);

		// Watch the directory containing the entry point to catch new files
		// that might be imported. The ignore patterns will filter out build artifacts.
		const entryDir = path.dirname(deployParams.entry.file);
		if (entryDir && entryDir !== ".") {
			paths.push(entryDir);
		}
	}

	// Watch assets directory if configured
	if (deployParams.assetsOptions?.directory) {
		const watchDir = deployParams.projectRoot || process.cwd();
		const assetsPath = path.resolve(
			watchDir,
			deployParams.assetsOptions.directory
		);
		paths.push(assetsPath);
	}

	// Watch Workers Sites bucket if configured
	if (deployParams.legacyAssetPaths) {
		const watchDir = deployParams.projectRoot || process.cwd();
		const sitePath = path.resolve(watchDir, deployParams.legacyAssetPaths.baseDirectory);
		paths.push(sitePath);
	}

	return paths;
}
