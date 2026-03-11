import fs from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");

const FILES = [
  "index.html",
  "products.html",
  "cart.html",
  "contact.html",
  "account.html",
  "README.md",
  path.join("css", "style.css"),
  path.join("js", "app.js"),
  path.join("js", "catalog.js"),
];

const DIRS = ["images"];

async function exists(p) {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else if (entry.isFile()) await fs.copyFile(s, d);
  }
}

async function gatherTextFiles(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await gatherTextFiles(full)));
    else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if ([".html", ".css", ".js", ".md", ".svg"].includes(ext)) out.push(full);
    }
  }
  return out;
}

async function assertNoExternalLinks() {
  const files = await gatherTextFiles(DIST);
  const offenders = [];
  for (const file of files) {
    const content = await fs.readFile(file, "utf8");
    const hasExternalUrl =
      /https?:\/\/(?!www\.w3\.org\/2000\/svg)(?!www\.w3\.org\/1999\/xlink)/i.test(content);
    if (hasExternalUrl) offenders.push(path.relative(ROOT, file));
  }
  if (offenders.length > 0) {
    throw new Error(`External links found in build output:\n- ${offenders.join("\n- ")}`);
  }
}

async function main() {
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });

  for (const rel of FILES) {
    const src = path.join(ROOT, rel);
    const dest = path.join(DIST, rel);
    if (!(await exists(src))) throw new Error(`Missing required file: ${rel}`);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.copyFile(src, dest);
  }

  for (const dir of DIRS) {
    const src = path.join(ROOT, dir);
    if (!(await exists(src))) continue;
    await copyDir(src, path.join(DIST, dir));
  }

  await assertNoExternalLinks();
  console.log("Build OK → dist/");
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
