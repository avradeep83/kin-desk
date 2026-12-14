// Point Kin Desk at the pharmacy's real address.
//
//   node tools/set-origin.mjs https://ballygunge-pharmacy.vercel.app
//
// It rewrites the peer origin in the five places that hold it: the page script, the page's
// default consent text, the network source (.hocon), the published network file and the
// manifest's allowed_peers. Run it before deploying, then commit the result.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const next = (process.argv[2] || "").replace(/\/$/, "");
if (!/^https?:\/\/[^/]+$/.test(next)) {
  console.error("Usage: node tools/set-origin.mjs https://your-pharmacy-project.vercel.app");
  process.exit(1);
}

const app = readFileSync(ROOT + "app.js", "utf8");
const found = app.match(/origin: "(https?:\/\/[^"]+)"/);
if (!found) {
  console.error("Could not find the pharmacy origin in app.js. Edit it by hand.");
  process.exit(1);
}
const previous = found[1];
if (previous === next) {
  console.log(`Already set to ${next}. Nothing to do.`);
  process.exit(0);
}

const files = ["app.js", "index.html", "kin_desk.hocon", "kin_desk.network.json"];
for (const file of files) {
  const path = ROOT + file;
  const before = readFileSync(path, "utf8");
  const after = before.split(previous).join(next);
  if (before === after) {
    console.log(`  ${file}: no mention of ${previous}, left alone`);
    continue;
  }
  writeFileSync(path, after);
  console.log(`  ${file}: ${previous} -> ${next}`);
}

const manifestPath = ROOT + "agent-manifest.json";
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.allowed_peers = [next];
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(`  agent-manifest.json: allowed_peers = ["${next}"]`);

console.log("");
console.log("Done. Now run the checks:");
console.log("  node tools/check.mjs");
console.log('  node --test "tests/*.test.mjs"');
console.log("And make sure the pharmacy's own bridge lists this site's origin (its tools/set-origin.mjs).");
