# GenAI.Land

A snow globe village for learning AI and agent concepts. One static page, no build step.

- `public/index.html` holds the page, styles, scene drawing and snow simulation.
- Content lives in the `STOPS` array near the top of the script: place name, concept, copy, key terms, and the landmark's position in the globe. Landmark drawings are in `ART`, keyed by the same id.

```bash
npx wrangler dev      # preview locally
npx wrangler deploy   # publish to Cloudflare
```
