import assert from "node:assert/strict";
import { test } from "node:test";
import { pathMatcher } from "../src/globs.mjs";

test("a glob without a slash matches the file name at any depth", () => {
  const excluded = pathMatcher(["*.snap", "package-lock.json"]);
  assert.equal(excluded("tests/__snapshots__/cart.snap"), true);
  assert.equal(excluded("package-lock.json"), true);
  assert.equal(excluded("apps/web/package-lock.json"), true);
  assert.equal(excluded("package-lock.json.md"), false);
});

test("a trailing slash matches everything under the directory", () => {
  const excluded = pathMatcher(["dist/"]);
  assert.equal(excluded("dist/assets/app.js"), true);
  assert.equal(excluded("src/dist/app.js"), false);
  assert.equal(excluded("dist.js"), false);
});

test("* stays inside a segment and ** crosses segments", () => {
  const excluded = pathMatcher(["docs/*.pdf", "src/**/generated/*.ts"]);
  assert.equal(excluded("docs/guide.pdf"), true);
  assert.equal(excluded("docs/fr/guide.pdf"), false);
  assert.equal(excluded("src/generated/api.ts"), true);
  assert.equal(excluded("src/shop/cart/generated/api.ts"), true);
  assert.equal(excluded("src/shop/cart/api.ts"), false);
});

test("regular expression characters in a glob are literal", () => {
  const excluded = pathMatcher(["routes/[id]/page.(v2).js"]);
  assert.equal(excluded("routes/[id]/page.(v2).js"), true);
  assert.equal(excluded("routes/i/page.v2.js"), false);
});

test("no glob excludes nothing", () => {
  assert.equal(pathMatcher([])("a.txt"), false);
});
