# Wrongler 🚀

> Wrangler with YOLO mode - because sometimes you just gotta ship it

## ⚠️ WARNING: FOR FUN ONLY ⚠️

**This project is called WRONGler for a reason.**

- 🎲 **DO NOT use this for serious/production work**
- 🎪 **This is a fun side project and experimental wrapper**
- 💥 **YOLO deploy is exactly what it sounds like - use at your own risk**
- 🎢 **Automatic deployments on every save can go hilariously wrong**
- 🤡 **No warranties, no guarantees, just pure YOLO energy**

If you're looking for a reliable, production-ready deployment tool, use [Wrangler](https://github.com/cloudflare/workers-sdk) directly. If you want to live dangerously and have some fun, welcome aboard! 🎉

---

**Wrongler** is a lightweight wrapper around [Cloudflare's Wrangler](https://github.com/cloudflare/workers-sdk) that adds **YOLO Mode** - automatic redeployment on file changes, inspired by AWS SAM's `sam sync --watch`.

## Installation

Requires Node.js 22.19 or later (Wrangler 4.173+ refuses to start on anything older).

```bash
# Install wrongler
npm install -g @gryczka/wrongler

# wrongler requires wrangler as a peer dependency
npm install -g wrangler
```

Or use both together:
```bash
npm install -g @gryczka/wrongler wrangler
```

## What is YOLO Mode?

YOLO Mode watches your Worker files and automatically redeploys to Cloudflare's edge on every save. Perfect for rapid development iterations!

### Features

- ✅ **Auto-deploy on save** - 50ms debounce for rapid changes
- ✅ **Smart file watching** - Skips `node_modules`, `.git`, `.wrangler`, `dist` and `build`
- ✅ **Any Wrangler config** - Reads `wrangler.json`, `wrangler.jsonc` (comments and all) or `wrangler.toml`, or whatever you point `--config` at. Like Wrangler, it looks in parent folders too, so YOLO from `src/` if you must
- ✅ **Static assets too** - Your `assets.directory` (or Workers Sites bucket) is watched, even if it's called `dist` or `build`. Rebuild your SPA, watch it ship. Anything Wrangler writes itself (`--outdir`, `--outfile`) is skipped, so no infinite YOLO loops
- ✅ **Condensed output** - Clean, minimal deployment info
- ✅ **Error resilient** - Stays in watch mode even if deployment fails
- ✅ **Graceful shutdown** - Clean exit on Ctrl+C

## Usage

### Basic YOLO Mode
```bash
wrongler deploy --yolo
```

This will:
1. Deploy your Worker initially
2. Watch for file changes
3. Automatically redeploy on save
4. Show condensed deployment output with URLs

### Verbose Output
```bash
wrongler deploy --yolo --verbose
```

Shows full deployment output instead of condensed mode.

### With Environment
```bash
wrongler deploy --yolo --env staging
```

Deploys to the same Worker plain `wrangler deploy --env staging` would (`my-worker-staging` by default), not your production one.

### With Custom Entry Point
```bash
wrongler deploy src/worker.ts --yolo
```

### With Custom Worker Name
```bash
wrongler deploy --yolo --name my-worker
```

All standard Wrangler deploy flags work with YOLO mode! Every redeploy is just your exact command again, minus `--yolo` and `--verbose`/`-v`, so `--config`, `--var`, `--keep-vars`, `--routes` and friends reach Wrangler untouched.

### Example Output

```
🚀 YOLO Mode activated - watching for changes...

Watching:
  - wrangler.toml
  - index.js
  - /project/dir

~ index.js
[4:41:34 PM] Deployment #1 starting...
[4:41:40 PM] ✓ Deployment #1 (5732ms)
  └─ Worker: https://my-worker.account.workers.dev
  └─ Preview: https://982b47f4-my-worker.account.workers.dev
  └─ Version: 982b47f4-5d2d-471b-a084-508acc7a2bc4

~ index.js
[4:41:45 PM] Deployment #2 starting...
[4:41:50 PM] ✓ Deployment #2 (4823ms)
  └─ Worker: https://my-worker.account.workers.dev
  └─ Preview: https://a8b2c3d4-my-worker.account.workers.dev
  └─ Version: a8b2c3d4-e5f6-7890-abcd-ef1234567890
```

## Regular Wrangler Commands

Wrongler is a drop-in replacement for Wrangler. All commands work exactly the same:

```bash
wrongler dev
wrongler deploy
wrongler tail
wrongler kv key put
# ... all other wrangler commands
```

Wrongler stays out of the way while they run:

- Its "you're using WRONG-ler" warning goes to stderr, so `wrongler deployments list --json | jq` gets clean JSON
- Ctrl+C, `kill` and friends are passed on to Wrangler, so stopping `wrongler dev` really stops `wrangler dev` (and frees its port)
- Wrongler exits with Wrangler's exit code (130 after Ctrl+C), so scripts and CI see failures

## Why "Wrongler"?

Because adding auto-deploy on save is either brilliantly right or hilariously wrong depending on your perspective. It's called WRONG-ler because:

- Every file save triggers a deployment (what could go wrong? 😅)
- No confirmation, no safety nets, just pure deployment chaos
- It's the tool equivalent of "hold my beer and watch this"

**Use YOLO deploy solely for fun and at your own risk.** YOLO! 🎉

## Differences from Wrangler

Wrongler adds the `--yolo` flag to the `deploy` command for automatic redeployment on file changes. All other commands work exactly the same as wrangler.

## Development

### Setup
```bash
git clone https://github.com/Gryczka/wrongler.git
cd wrongler
npm install
npm run build
```

### Testing Locally
```bash
# Link globally
npm link

# Test in a Worker project
cd /path/to/your/worker
wrongler deploy
```

### Building
```bash
npm run build
```

### Testing
```bash
npm test   # builds, then runs the node:test suite in test/
```

## License

This project maintains the same dual MIT OR Apache-2.0 license as the original Wrangler project.

- MIT License: See [LICENSE-MIT](LICENSE-MIT)
- Apache 2.0 License: See [LICENSE-APACHE](LICENSE-APACHE)

## Credits

- **Wrangler**: Created and maintained by [Cloudflare](https://github.com/cloudflare/workers-sdk)
- **YOLO Mode**: Added by [Gryczka](https://github.com/Gryczka)
- **Inspired by**: AWS SAM's `sam sync --watch` feature

## Links

- [GitHub Repository](https://github.com/Gryczka/wrongler)
- [npm Package](https://www.npmjs.com/package/@gryczka/wrongler)
- [Feature Branch with YOLO Mode](https://github.com/Gryczka/workers-sdk-wrangler-yolo/tree/feat/yolo-mode)
- [Original Wrangler](https://github.com/cloudflare/workers-sdk)

---

## Disclaimer

**This is an unofficial, experimental wrapper for fun purposes only.** Not affiliated with or endorsed by Cloudflare.

⚠️ **IMPORTANT**:
- This project is for entertainment and experimentation
- Not intended for production or serious development work
- Use at your own risk - automatic deployments can have unexpected consequences
- When in doubt, use [official Wrangler](https://github.com/cloudflare/workers-sdk) instead

**Made with ☕ and YOLO spirit** - but seriously, don't use this for anything important! 🎲
