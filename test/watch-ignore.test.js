const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createIgnoreMatcher } = require("../dist/yolo/watch");

const root = path.resolve("/projects/build/my-worker");
const ignored = createIgnoreMatcher(root);
const at = (...parts) => path.join(root, ...parts);

test("ignores dependency, VCS, build and state directories", () => {
	for (const dir of ["node_modules", ".git", ".wrangler", "dist", "build"]) {
		assert.equal(ignored(at(dir)), true, dir);
		assert.equal(ignored(at(dir, "nested", "file.js")), true, dir);
	}
	assert.equal(ignored(at("src", "node_modules", "pkg", "index.js")), true);
	assert.equal(ignored(at(".wrangler", "tmp", "bundle.js")), true);
});

test("watches source files", () => {
	assert.equal(ignored(root), false);
	assert.equal(ignored(at("src", "index.ts")), false);
	assert.equal(ignored(at("wrangler.jsonc")), false);
	assert.equal(ignored(at("src", "distance.ts")), false);
});

test("only checks path segments below the project root", () => {
	// root itself lives under a folder named "build"
	assert.equal(ignored(at("src", "index.ts")), false);
	assert.equal(ignored(path.resolve("/elsewhere/dist/file.js")), false);
});

test("a configured assets folder is watched, even when it's called dist", () => {
	const assets = at("dist");
	const withAssets = createIgnoreMatcher(root, { watchedDirs: [assets] });
	assert.equal(withAssets(assets), false);
	assert.equal(withAssets(at("dist", "index.html")), false);
	assert.equal(withAssets(at("dist", "build", "app.js")), false);
	// ...but still never its node_modules, .git or .wrangler
	assert.equal(withAssets(at("dist", "node_modules", "x.js")), true);
	// and other build folders stay skipped
	assert.equal(withAssets(at("build", "out.js")), true);
});

test("Wrangler's --outdir/--outfile output is never watched", () => {
	const m = createIgnoreMatcher(root, {
		watchedDirs: [at("public")],
		ignoredPaths: [at("public", "_worker"), at("out.js")],
	});
	assert.equal(m(at("public", "_worker", "index.js")), true);
	assert.equal(m(at("out.js")), true);
	assert.equal(m(at("public", "index.html")), false);
});
