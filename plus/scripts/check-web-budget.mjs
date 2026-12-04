import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const assets = join(process.cwd(), "apps", "web", "dist", "assets");
const files = readdirSync(assets);
const entry = (pattern) => files.find((name) => pattern.test(name));

const indexPath = entry(/^index-.*\.js$/);
const indexCss = entry(/^index-.*\.css$/);
const aurora = entry(/^AuroraCanvas-.*\.js$/);
if (indexPath === undefined || indexCss === undefined) {
  throw new Error("The web build is missing index JS/CSS assets.");
}

const gzip = (name) => gzipSync(readFileSync(join(assets, name))).byteLength;
const kib = (bytes) => Math.round((bytes / 1024) * 10) / 10;

const budgets = {
  entryJsKib: 120,
  entryCssKib: 80,
  initialKib: 200,
  lazyAuroraKib: 260,
};
const measured = {
  entryJsKib: kib(gzip(indexPath)),
  entryCssKib: kib(gzip(indexCss)),
  initialKib: kib(gzip(indexPath) + gzip(indexCss)),
  lazyAuroraKib: aurora === undefined ? 0 : kib(gzip(aurora)),
};

const failures = Object.entries(budgets)
  .filter(([key, limit]) => measured[key] > limit)
  .map(([key, limit]) => `${key}: ${measured[key]} KiB > ${limit} KiB`);

console.log(JSON.stringify({ budgets, measured }, null, 2));
if (failures.length > 0) {
  console.error(`Web budget exceeded:\n${failures.join("\n")}`);
  process.exit(1);
}
