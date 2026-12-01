// Stand-in for `wrangler dev`: runs until it gets SIGTERM, then exits 7
process.on("SIGTERM", () => process.exit(7));
setTimeout(() => process.exit(1), 10_000);
