/**
 * Runs Wrangler as a child process and gets out of its way
 */

import { spawn, type ChildProcess } from "node:child_process";
import os from "node:os";

/** Signals we pass on to Wrangler instead of dying on our own */
export const FORWARDED_SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * Exit code for a child that exited with `code` or was killed by `signal`,
 * using the shell convention 128 + signal number (SIGTERM → 143).
 */
export function exitCodeFor(code: number | null, signal: NodeJS.Signals | null): number {
	if (code !== null) {
		return code;
	}
	if (signal) {
		const num = os.constants.signals[signal];
		return typeof num === "number" ? 128 + num : 1;
	}
	return 1;
}

/**
 * Hands SIGINT / SIGTERM / SIGHUP to the child instead of exiting right away.
 * Without this, `kill <wrongler pid>` killed wrongler but left `wrangler dev`
 * running in the background, still holding its port. Returns a function that
 * removes the handlers again.
 */
export function forwardSignals(child: ChildProcess): () => void {
	const handlers = FORWARDED_SIGNALS.map((signal) => {
		const handler = () => {
			if (child.exitCode === null && child.signalCode === null) {
				child.kill(signal);
			}
		};
		process.on(signal, handler);
		return [signal, handler] as const;
	});

	return () => {
		for (const [signal, handler] of handlers) {
			process.off(signal, handler);
		}
	};
}

/**
 * Runs `node <script> ...args` with inherited stdio and resolves with how it
 * ended. Signals sent to wrongler while it runs are forwarded to the child.
 */
export function runForwarded(
	script: string,
	args: string[]
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [script, ...args], {
			stdio: "inherit",
			shell: false,
		});
		const stopForwarding = forwardSignals(child);

		child.on("error", (error) => {
			stopForwarding();
			reject(error);
		});

		child.on("exit", (code, signal) => {
			stopForwarding();
			resolve({ code, signal });
		});
	});
}
