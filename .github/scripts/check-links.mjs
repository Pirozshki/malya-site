#!/usr/bin/env node
/**
 * Fails on placeholder CTAs (href="#"/empty/javascript:), broken relative
 * paths, HTTP >=400 destinations, and target=_blank without rel=noopener.
 * Proven against git history commit 2656459 (App Store href="#").
 */
import { readFile, readdir, access } from "node:fs/promises";
import { join, dirname } from "node:path";

const ROOT = process.cwd();
const HREF_RE =
  /<a\b([^>]*)>/gi;
const ATTR_RE = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gi;

function attrs(tagAttrs) {
  const out = {};
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(tagAttrs))) {
    out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return out;
}

function isPlaceholder(href) {
  const h = (href || "").trim();
  return h === "" || h === "#" || /^javascript:/i.test(h);
}

async function listHtml() {
  return (await readdir(ROOT)).filter((n) => n.endsWith(".html")).sort();
}

async function fileExists(rel) {
  try {
    await access(join(ROOT, rel));
    return true;
  } catch {
    return false;
  }
}

async function checkHttp(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    let res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": "malya-site-check-links/1.0" },
    });
    if (res.status === 405 || res.status === 403 || res.status === 400) {
      res = await fetch(url, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": "malya-site-check-links/1.0" },
      });
    }
    return res.status;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const pages = await listHtml();
  const errors = [];
  const seenHttp = new Map();

  for (const page of pages) {
    const html = await readFile(join(ROOT, page), "utf8");
    let m;
    HREF_RE.lastIndex = 0;
    while ((m = HREF_RE.exec(html))) {
      const a = attrs(m[1]);
      const href = a.href;
      if (href === undefined) {
        errors.push(`${page}: <a> missing href`);
        continue;
      }

      if (isPlaceholder(href)) {
        errors.push(
          `${page}: placeholder CTA href=${JSON.stringify(href)} (use a real destination; historical weed was App Store href="#")`,
        );
        continue;
      }

      if (a.target === "_blank") {
        const rel = (a.rel || "").toLowerCase().split(/\s+/);
        if (!rel.includes("noopener")) {
          errors.push(
            `${page}: target=_blank on ${href} needs rel containing noopener`,
          );
        }
      }

      if (/^mailto:/i.test(href) || /^tel:/i.test(href)) continue;

      if (/^https?:\/\//i.test(href)) {
        if (!seenHttp.has(href)) {
          try {
            const status = await checkHttp(href);
            seenHttp.set(href, status);
          } catch (err) {
            seenHttp.set(href, `error:${err.cause?.code || err.message}`);
          }
        }
        const status = seenHttp.get(href);
        if (typeof status === "string" || status >= 400) {
          errors.push(`${page}: ${href} -> ${status}`);
        }
        continue;
      }

      // Site-root or relative file links
      const pathOnly = href.split(/[?#]/)[0];
      if (!pathOnly || pathOnly.startsWith("#")) continue;
      const rel = pathOnly.startsWith("/")
        ? pathOnly.slice(1)
        : join(dirname(page), pathOnly);
      if (!(await fileExists(rel))) {
        errors.push(`${page}: missing local target ${href} (resolved ${rel})`);
      }
    }
  }

  if (errors.length) {
    console.error("FAIL check-links");
    for (const e of errors) console.error(`  ${e}`);
    process.exit(1);
  }

  console.log(`PASS check-links (${pages.length} pages, ${seenHttp.size} http urls)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
