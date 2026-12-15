const { test } = require("node:test");
const assert = require("node:assert/strict");
const { rows, firstRow } = require("../dist/index.js");

/** Un cliente falso que devuelve lo que le digamos y guarda lo que recibe. */
const fakeClient = (result) => {
  const seen = [];
  return {
    seen,
    execute: async (query) => {
      seen.push(query);
      return result;
    },
  };
};

test("rows: pasa la consulta tal cual y devuelve las filas", async () => {
  const client = fakeClient({ rows: [{ id: 1 }, { id: 2 }], rowCount: 2 });
  const query = { sql: "SELECT 1" };
  assert.deepEqual(await rows(client, query), [{ id: 1 }, { id: 2 }]);
  assert.equal(client.seen[0], query);
});

test("firstRow: la primera fila, o null sin filas", async () => {
  assert.deepEqual(await firstRow(fakeClient({ rows: [{ id: 7 }, { id: 8 }] }), {}), { id: 7 });
  assert.equal(await firstRow(fakeClient({ rows: [] }), {}), null);
});

test("rows: un resultado sin filas lanza en vez de devolver undefined", async () => {
  await assert.rejects(rows(fakeClient(undefined), {}), /no devolvió filas/);
  await assert.rejects(firstRow(fakeClient({ count: 1 }), {}), /no devolvió filas/);
});

test("rows: un error del cliente llega tal cual", async () => {
  const client = { execute: async () => { throw new Error("relation does not exist"); } };
  await assert.rejects(rows(client, {}), /relation does not exist/);
});
