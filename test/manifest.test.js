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

test("jobs y secrets: las mismas reglas que el servidor", () => {
  const problems = (over) => validateManifest({ ...MIN, ...over });
  assert.ok(
    problems({ jobs: [{ id: "sync", every: "1m" }] }).includes(
      "jobs.0.every: como mínimo 5m",
    ),
  );
  assert.ok(
    problems({ jobs: [{ id: "una tarea", every: "15m" }] }).includes(
      "jobs.0.id: letras, números, guiones y _, empezando por letra (hasta 40)",
    ),
  );
  assert.ok(
    problems({
      jobs: [
        { id: "a", every: "1h" },
        { id: "a", every: "2h" },
      ],
    }).includes("jobs.1.id: repetido"),
  );
  assert.ok(
    problems({
      secrets: [
        { id: "apiKey", kind: "text", label: "x" },
        { id: "apiKey", kind: "text", label: "y" },
      ],
    }).includes("secrets.1.id: repetido"),
  );
  assert.ok(
    problems({ jobs: [{ id: "a", every: "05m" }] }).includes(
      "jobs.0.every: formato: número y m, h o d",
    ),
  );
  assert.deepEqual(
    problems({
      jobs: [{ id: "sync", every: "15m" }],
      secrets: [{ id: "apiKey", kind: "text", label: "x" }],
    }),
    [],
  );
});

test("jobs y secrets: id no-string, every de 7 cifras y formato malo de secrets.id", () => {
  const problems = (over) => validateManifest({ ...MIN, ...over });
  assert.ok(
    problems({ jobs: [{ id: 5, every: "15m" }] }).includes(
      "jobs.0.id: Invalid input: expected string, received number",
    ),
  );
  assert.ok(
    problems({ jobs: [{ every: "15m" }] }).includes(
      "jobs.0.id: Invalid input: expected string, received undefined",
    ),
  );
  assert.ok(
    problems({ secrets: [{ id: null, kind: "text", label: "x" }] }).includes(
      "secrets.0.id: Invalid input: expected string, received null",
    ),
  );
  assert.ok(
    problems({ jobs: [{ id: "a", every: 15 }] }).includes(
      "jobs.0.every: Invalid input: expected string, received number",
    ),
  );
  assert.ok(
    problems({ jobs: [{ id: "a", every: "1000000m" }] }).includes(
      "jobs.0.every: formato: número y m, h o d",
    ),
  );
  assert.deepEqual(problems({ jobs: [{ id: "a", every: "999999m" }] }), []);
  assert.ok(
    problems({
      secrets: [{ id: "1clave", kind: "text", label: "x" }],
    }).includes(
      "secrets.0.id: letras, números, guiones y _, empezando por letra (hasta 40)",
    ),
  );
  assert.ok(
    problems({
      secrets: [{ id: "a".repeat(41), kind: "text", label: "x" }],
    }).includes(
      "secrets.0.id: letras, números, guiones y _, empezando por letra (hasta 40)",
    ),
  );
});

test("inbound: las mismas reglas de id que el servidor", () => {
  assert.deepEqual(validateManifest({ ...MIN, inbound: [{ id: "stripe" }] }), []);
  assert.ok(
    validateManifest({ ...MIN, inbound: [{ id: "9mal" }] }).includes(
      "inbound.0.id: letras, números, guiones y _, empezando por letra (hasta 40)",
    ),
  );
  assert.ok(
    validateManifest({ ...MIN, inbound: [{ id: "a" }, { id: "a" }] }).includes(
      "inbound.1.id: repetido",
    ),
  );
  assert.ok(validateManifest({ ...MIN, inbound: [{ id: "a", x: 1 }] }).length > 0);
});

test("outboundWebhooks: solo true o false", () => {
  assert.deepEqual(validateManifest({ ...MIN, outboundWebhooks: true }), []);
  assert.deepEqual(validateManifest({ ...MIN, outboundWebhooks: false }), []);
  assert.ok(validateManifest({ ...MIN, outboundWebhooks: "sí" }).length > 0);
});

// D80: mismas reglas que `ownPermissionList` y el esquema de `apps/server/src/plugins/manifest.ts`.
test("ownPermissions: válido, id en mayúsculas, repetido, 51, sin label", () => {
  const problems = (ownPermissions) =>
    validateManifest({ ...MIN, ownPermissions });
  assert.deepEqual(
    problems([{ id: "aprobar", label: "Aprobar etiquetas" }]),
    [],
  );
  assert.deepEqual(
    problems([{ id: "ver-todo", label: "x", hint: "y".repeat(500) }]),
    [],
  );
  const bad = [
    [{ id: "Aprobar", label: "x" }],
    [{ id: "9a", label: "x" }],
    [{ id: "a".repeat(41), label: "x" }],
    [{ id: 3, label: "x" }],
    [
      { id: "a", label: "x" },
      { id: "a", label: "y" },
    ],
    Array.from({ length: 51 }, (_, i) => ({ id: `p${i}`, label: "x" })),
    [{ id: "a" }],
    [{ id: "a", label: "" }],
    [{ id: "a", label: "x".repeat(201) }],
    [{ id: "a", label: "x", hint: "y".repeat(501) }],
    [{ id: "a", label: "x", hint: 3 }],
    [{ id: "a", label: "x", extra: 1 }],
    ["a"],
    "a",
  ];
  for (const list of bad) {
    const out = problems(list);
    assert.ok(out.length > 0, JSON.stringify(list).slice(0, 80));
    assert.ok(
      out.every((p) => p.startsWith("ownPermissions")),
      out.join(" | "),
    );
  }
  assert.ok(
    problems([{ id: "Aprobar", label: "x" }]).includes(
      "ownPermissions.0.id: minúsculas, números y guiones, empezando por letra (hasta 40)",
    ),
  );
  assert.ok(
    problems([
      { id: "a", label: "x" },
      { id: "a", label: "y" },
    ]).includes("ownPermissions.1.id: repetido"),
  );
  assert.ok(
    problems(
      Array.from({ length: 51 }, (_, i) => ({ id: `p${i}`, label: "x" })),
    ).includes("ownPermissions: como mucho 50"),
  );
  assert.deepEqual(
    problems(
      Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, label: "x" })),
    ),
    [],
  );
});

// D82: un permiso de plugin (`/p/…`) no se pide en `permissions`, como `requestedPermissionProblems`.
test("permissions con /p/… se rechaza", () => {
  const problems = (permissions) => validateManifest({ ...MIN, permissions });
  for (const path of [
    "/p/abcd1234/aprobar",
    "/P/abcd1234/aprobar",
    "/p",
    "/p/",
  ]) {
    const out = problems([{ path, actions: ["read"] }]);
    assert.equal(out.length, 1, path);
    assert.match(out[0], /^permissions\.0\.path: /);
    assert.match(out[0], /permiso de plugin/);
  }
  assert.deepEqual(problems([{ path: "/items", actions: ["read"] }]), []);
  assert.deepEqual(problems([{ path: "/purchases", actions: ["read"] }]), []);
});
