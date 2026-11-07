const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateManifest } = require("../dist/manifest.js");

const MIN = {
  manifestVersion: 2,
  id: "acme-etiquetas",
  version: "1.3.0",
  engine: ">=1.0.0 <2.0.0",
};

test("minSchema: 0 y 3 son válidos con migrations", () => {
  assert.deepEqual(
    validateManifest({ ...MIN, migrations: "migrations/", minSchema: 0 }),
    [],
  );
  assert.deepEqual(
    validateManifest({ ...MIN, migrations: "migrations/", minSchema: 3 }),
    [],
  );
});

test("minSchema: -1, 1.5 y '2' no valen", () => {
  for (const bad of [-1, 1.5, "2"]) {
    const problems = validateManifest({
      ...MIN,
      migrations: "migrations/",
      minSchema: bad,
    });
    assert.equal(problems.length, 1, String(bad));
    assert.ok(problems[0].startsWith("minSchema:"), problems[0]);
  }
});

test("minSchema mayor que 0 sin migrations", () => {
  assert.deepEqual(validateManifest({ ...MIN, minSchema: 1 }), [
    "minSchema: solo tiene sentido con migrations",
  ]);
});
