#!/usr/bin/env node
/**
 * Serves *.html and fails on axe serious/critical findings or known weed ids.
 */
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import puppeteer from "puppeteer-core";
import axeSource from "axe-core";

const ROOT = process.cwd();
const CHROME =
  process.env.CHROME_PATH ||
  "/usr/local/bin/google-chrome";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

async function listHtmlPages() {
  const entries = await readdir(ROOT);
  return entries.filter((name) => name.endsWith(".html")).sort();
}

function startServer() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const filePath =
        urlPath === "/" ? join(ROOT, "index.html") : join(ROOT, urlPath);
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403).end();
        return;
      }
      try {
        const body = await readFile(filePath);
        res.writeHead(200, {
          "Content-Type": MIME[extname(filePath)] || "application/octet-stream",
        });
        res.end(body);
      } catch {
        res.writeHead(404).end("not found");
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

/** Violation ids this repo already grew and must not grow back. */
const WEED_IDS = new Set([
  "label-content-name-mismatch",
  "color-contrast",
  "landmark-one-main",
  "region",
  "image-alt",
  "link-name",
]);

async function audit(page, url) {
  await page.goto(url, { waitUntil: "networkidle0" });
  await page.addScriptTag({
    content: typeof axeSource === "string" ? axeSource : axeSource.source,
  });
  return page.evaluate(async () => window.axe.run());
}

function isBlocking(violation) {
  return (
    violation.impact === "serious" ||
    violation.impact === "critical" ||
    WEED_IDS.has(violation.id)
  );
}

async function main() {
  const pages = await listHtmlPages();
  if (pages.length === 0) {
    console.error("check-a11y: no HTML pages found");
    process.exit(1);
  }

  const { server, port } = await startServer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  let failed = false;
  try {
    for (const name of pages) {
      const url = `http://127.0.0.1:${port}/${name === "index.html" ? "" : name}`;
      const page = await browser.newPage();
      const results = await audit(page, url);
      await page.close();

      const blockers = results.violations.filter(isBlocking);
      if (blockers.length === 0) {
        console.log(`PASS ${name}`);
        continue;
      }

      failed = true;
      console.error(`FAIL ${name}`);
      for (const v of blockers) {
        console.error(`  [${v.impact}] ${v.id}: ${v.help}`);
        for (const node of v.nodes.slice(0, 5)) {
          console.error(`    ${node.target.join(" ")}`);
        }
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  if (failed) {
    console.error(
      "\ncheck-a11y: fix axe blockers (serious/critical, or weed ids: " +
        [...WEED_IDS].join(", ") +
        ").",
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
