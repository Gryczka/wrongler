const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

const cli = path.join(__dirname, "..", "bin", "wrongler.js");

/** PIDs of `wrangler deploy` processes that are direct children of `ppid` */
function wranglerChildren(ppid) {
	const out = execFileSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf-8" });
	return out
		.split("\n")
		.map((line) => line.trim().split(/\s+/))
		.filter(([, parent, ...rest]) => parent === String(ppid) && rest.join(" ").includes("deploy"))
		.map(([pid]) => Number(pid));
}

function isAlive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

test(
	"SIGTERM during a YOLO deploy stops wrangler deploy too, instead of orphaning it",
	{ skip: process.platform === "win32" && "no POSIX signals on Windows", timeout: 30_000 },
	async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wrongler-yolo-"));
		fs.mkdirSync(path.join(dir, "src"));
		fs.writeFileSync(
			path.join(dir, "wrangler.jsonc"),
			`{
				// throwaway project, only ever deployed with --dry-run
				"name": "yolo-shutdown-test",
				"main": "src/index.ts",
				"compatibility_date": "2026-12-01",
				"account_id": "00000000000000000000000000000000",
			}`
		);
		fs.writeFileSync(
			path.join(dir, "src", "index.ts"),
			'export default { fetch() { return new Response("hi"); } };\n'
		);

		const child = spawn(process.execPath, [cli, "deploy", "--yolo", "--dry-run"], {
			cwd: dir,
			env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
		});
		let output = "";
		child.stdout.on("data", (d) => (output += d));
		child.stderr.on("data", (d) => (output += d));
		const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));

		// Wait until the initial `wrangler deploy` is running
		let deployPids = [];
		for (let i = 0; i < 100 && deployPids.length === 0; i++) {
			await new Promise((r) => setTimeout(r, 50));
			deployPids = wranglerChildren(child.pid);
		}
		assert.ok(deployPids.length > 0, `wrangler deploy never started:\n${output}`);

		child.kill("SIGTERM");
		const code = await exited;

		assert.equal(code, 0);
		assert.match(output, /cancelled \(SIGTERM passed on to Wrangler\)/);
		assert.match(output, /stopped after 0 deployments/);
		for (const pid of deployPids) {
			assert.equal(isAlive(pid), false, `wrangler deploy (pid ${pid}) outlived wrongler`);
		}

		fs.rmSync(dir, { recursive: true, force: true });
	}
);
