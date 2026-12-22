// Prints the CSP hash sources ('sha256-...') of the inline <script>s in a built HTML file.
//
// React Router's SPA build inlines a few scripts into index.html (the route context, the
// module entry, the color scheme script in app/root.tsx). Their contents change with every
// build, so the Docker build computes their hashes and puts them into nginx's CSP.
//
//   node scripts/csp-script-hashes.mjs build/client/index.html

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("usage: csp-script-hashes.mjs <index.html>");
  process.exit(1);
}

const html = readFileSync(file, "utf8");
const hashes = [];
for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (/\bsrc\s*=/.test(attributes)) continue;
  hashes.push(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
}

if (hashes.length === 0) {
  console.error(`No inline scripts found in ${file}: is it the right file?`);
  process.exit(1);
}

console.log(hashes.join(" "));
