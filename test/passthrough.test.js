const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { exitCodeFor, runForwarded } = require("../dist/passthrough");

const fixture = path.join(__dirname, "fixtures", "wait-for-sigterm.js");
const cli = path.join(__dirname, "..", "bin", "wrongler.js");

test("exit codes follow the shell convention for signals", () => {
	assert.equal(exitCodeFor(0, null), 0);
	assert.equal(exitCodeFor(3, null), 3);
	assert.equal(exitCodeFor(null, "SIGINT"), 130);
	assert.equal(exitCodeFor(null, "SIGTERM"), 143);
	assert.equal(exitCodeFor(null, null), 1);
});

test(
	"SIGTERM sent to wrongler reaches the child instead of orphaning it",
	{ skip: process.platform === "win32" && "no POSIX signals on Windows" },
	async () => {
		const run = runForwarded(fixture, []);
		// Give the child a moment to install its handler
		await new Promise((resolve) => setTimeout(resolve, 300));
		process.kill(process.pid, "SIGTERM");
		const result = await run;
		// The fixture exits 7 when it receives SIGTERM
		assert.deepEqual(result, { code: 7, signal: null });
		// ...and our handler is gone again afterwards
		assert.equal(process.listenerCount("SIGTERM"), 0);
	}
);

test("the WRONG-ler warning stays out of stdout", () => {
	const result = spawnSync(process.execPath, [cli, "--version"], { encoding: "utf-8" });
	assert.equal(result.status, 0);
	assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+$/);
	assert.match(result.stderr, /WRONG-ler/);
});
