#!/usr/bin/env node
/**
 * /no-comments for this static site: shipped *.html must not contain
 * HTML or CSS comments. Restating section banners and "replace once live"
 * workarounds lived in comments (see 2656459); encode constraints in checks.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = process.cwd();
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const CSS_COMMENT = /\/\*[\s\S]*?\*\//g;

async function main() {
  const pages = (await readdir(ROOT)).filter((n) => n.endsWith(".html")).sort();
  const errors = [];

  for (const page of pages) {
    const html = await readFile(join(ROOT, page), "utf8");
    for (const m of html.matchAll(HTML_COMMENT)) {
      const preview = m[0].replace(/\s+/g, " ").slice(0, 80);
      errors.push(`${page}: HTML comment ${preview}`);
    }
    // Only scan <style> blocks for CSS comments (avoid matching unrelated text)
    for (const style of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      for (const m of style[1].matchAll(CSS_COMMENT)) {
        const preview = m[0].replace(/\s+/g, " ").slice(0, 80);
        errors.push(`${page}: CSS comment ${preview}`);
      }
    }
  }

  if (errors.length) {
    console.error("FAIL check-no-comments");
    for (const e of errors) console.error(`  ${e}`);
    console.error(
      "\nDelete restating comments; keep constraints in validators/tests instead.",
    );
    process.exit(1);
  }

  console.log(`PASS check-no-comments (${pages.length} pages)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
