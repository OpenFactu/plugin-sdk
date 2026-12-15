// Manifiesto v2 de un plugin: tipo y validación a mano (el SDK no depende de zod).
// Mismas reglas que `apps/server/src/plugins/manifest.ts`; si cambia una, cambia la otra.

export interface PluginUiManifest {
  routes?: Array<{
    path: string;
    title: string;
    type: "table" | "form" | "custom" | "dashboard";
    icon?: string;
    config?: Record<string, unknown>;
  }>;
  modules?: Array<{
    id: string;
    label: string;
    icon: string;
    subTabs?: Array<{ label: string; path: string; icon?: string }>;
  }>;
  subTabs?: Array<{
    moduleId: string;
    label: string;
    path: string;
    icon?: string;
  }>;
  dashboardWidgets?: Array<{
    id: string;
    title: string;
    subtitle?: string;
    component: string;
    size?: "sm" | "md" | "lg" | "full";
    order?: number;
  }>;
  themes?: Array<{
    id: string;
    label: string;
    description?: string;
    colorPrimary: string;
    colorAccent: string;
    themeMode: "light" | "dark";
  }>;
}

export interface PluginManifestV2 {
  manifestVersion: 2;
  id: string;
  version: string;
  engine: string;
  name?: string;
  description?: string;
  author?: string;
  logo?: string;
  runtime?: { entry: string };
  permissions?: Array<{
    path: string;
    actions: Array<"read" | "write" | "delete">;
  }>;
  /**
   * D80: permisos propios. Quedan como `/p/<shortId>/<id>` (`names.permission(id)`), solo en las
   * empresas que tienen activa una versión que los declara. `label` puede ser una clave de tus
   * traducciones, como `name`.
   */
  ownPermissions?: Array<{ id: string; label: string; hint?: string }>;
  network?: string[];
  events?: string[];
  extensionPoints?: string[];
  jobs?: Array<{ id: string; every: string }>;
  secrets?: Array<{ id: string; kind: "text" | "certificate"; label: string }>;
  /** Entradas públicas (webhooks): `POST /api/hooks/<shortId>/<tenantId>/<id>`. */
  inbound?: Array<{ id: string }>;
  /** Avisos firmados a direcciones que pone la empresa (`outbound.enqueue`). Se pide como red `*`. */
  outboundWebhooks?: boolean;
  migrations?: string;
  /**
   * D25: la versión que declara las migraciones dice cuál es la más antigua que aún funciona con
   * su esquema (número de migración, entero >= 0). El suelo de una empresa es el mayor
   * `minSchema` de las migraciones que tiene aplicadas.
   */
  minSchema?: number;
  ui?: PluginUiManifest;
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const COMPARATOR = /^(>=|<=|>|<|=)?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const ROOT_KEYS = [
  "manifestVersion",
  "id",
  "version",
  "engine",
  "name",
  "description",
  "author",
  "logo",
  "runtime",
  "permissions",
  "ownPermissions",
  "network",
  "events",
  "extensionPoints",
  "jobs",
  "secrets",
  "inbound",
  "outboundWebhooks",
  "migrations",
  "minSchema",
  "ui",
];

type Obj = Record<string, unknown>;

const WORK_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const WORK_ID_MESSAGE =
  "letras, números, guiones y _, empezando por letra (hasta 40)";
const MIN_JOB_EVERY_MS = 5 * 60_000;
const EVERY_RE = /^([1-9][0-9]{0,5})(m|h|d)$/;
const UNIT_MS: Record<string, number> = {
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

// Mismas reglas que `OWN_PERMISSION_ID_RE` y `MAX_OWN_PERMISSIONS` del servidor
// (`core/plugins/identity/permissionRules.ts`).
const OWN_PERMISSION_ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
const OWN_PERMISSION_ID_MESSAGE =
  "minúsculas, números y guiones, empezando por letra (hasta 40)";
const MAX_OWN_PERMISSIONS = 50;

/** `'format'` si no es `<n>m|h|d` (sin cero delante, hasta seis cifras), `'min'` si es menos de 5 minutos. */
function everyProblem(every: unknown): "format" | "min" | null {
  const m = typeof every === "string" ? EVERY_RE.exec(every) : null;
  if (!m) return "format";
  return Number(m[1]) * UNIT_MS[m[2]] < MIN_JOB_EVERY_MS ? "min" : null;
}

/** Cómo nombra zod lo recibido en «expected string, received …». */
function receivedOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

/** El id de una tarea o de un secreto: formato y sin repetir dentro de su lista. */
function workId(
  obj: Obj,
  where: string,
  seen: Set<string>,
  out: string[],
): void {
  const id = obj.id;
  if (typeof id !== "string") {
    out.push(
      `${at(where, "id")}: Invalid input: expected string, received ${receivedOf(id)}`,
    );
    return;
  }
  if (!WORK_ID_RE.test(id)) out.push(`${at(where, "id")}: ${WORK_ID_MESSAGE}`);
  else if (seen.has(id)) out.push(`${at(where, "id")}: repetido`);
  seen.add(id);
}

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isSafeRelativePath(value: string): boolean {
  if (value === "" || value.includes("\\") || value.includes("\0"))
    return false;
  if (value.startsWith("/") || /^[a-zA-Z]:/.test(value)) return false;
  const segments = value.split("/");
  if (segments.slice(0, -1).some((s) => s === "")) return false;
  return !segments.some((s) => s === ".." || s.startsWith("."));
}

function at(where: string, key: string): string {
  return where ? `${where}.${key}` : key;
}

/** Comprueba que `obj` solo tenga las claves permitidas; las desconocidas son un problema. */
function checkKeys(
  obj: Obj,
  allowed: string[],
  where: string,
  out: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key))
      out.push(`${at(where, key)}: clave desconocida`);
  }
}

function str(
  obj: Obj,
  key: string,
  where: string,
  out: string[],
  required = true,
): void {
  const v = obj[key];
  if (v === undefined) {
    if (required) out.push(`${at(where, key)}: obligatorio`);
  } else if (typeof v !== "string" || (required && v === "")) {
    out.push(
      `${at(where, key)}: tiene que ser un texto${required ? " no vacío" : ""}`,
    );
  }
}

function relPath(
  obj: Obj,
  key: string,
  where: string,
  out: string[],
  required = true,
): void {
  const v = obj[key];
  if (v === undefined) {
    if (required) out.push(`${at(where, key)}: obligatorio`);
    return;
  }
  if (typeof v !== "string" || !isSafeRelativePath(v)) {
    out.push(
      `${at(where, key)}: tiene que ser una ruta relativa dentro del paquete (sin "..", "\\" ni ocultos)`,
    );
  }
}

function list(
  obj: Obj,
  key: string,
  where: string,
  out: string[],
): unknown[] | null {
  const v = obj[key];
  if (v === undefined) return null;
  if (!Array.isArray(v)) {
    out.push(`${at(where, key)}: tiene que ser una lista`);
    return null;
  }
  return v;
}

function each(
  items: unknown[] | null,
  where: string,
  out: string[],
  fn: (item: Obj, path: string) => void,
): void {
  (items ?? []).forEach((item, i) => {
    const path = `${where}.${i}`;
    if (!isObj(item)) out.push(`${path}: tiene que ser un objeto`);
    else fn(item, path);
  });
}

function oneOf(
  obj: Obj,
  key: string,
  values: string[],
  where: string,
  out: string[],
): void {
  const v = obj[key];
  if (typeof v !== "string" || !values.includes(v)) {
    out.push(`${at(where, key)}: tiene que ser uno de ${values.join(", ")}`);
  }
}

/** ¿Es una ruta del espacio de los permisos de plugin (`/p` o `/p/…`), válida o no? */
function isPluginSpace(path: string): boolean {
  return path === "/p" || path.startsWith("/p/");
}

/** D80: `ownPermissions` con las reglas del servidor (id, repetidos, máximo, `label`, `hint`). */
function validateOwnPermissions(input: Obj, out: string[]): void {
  const items = list(input, "ownPermissions", "", out);
  if (items && items.length > MAX_OWN_PERMISSIONS) {
    out.push(`ownPermissions: como mucho ${MAX_OWN_PERMISSIONS}`);
  }
  const seen = new Set<string>();
  each(items, "ownPermissions", out, (o, path) => {
    checkKeys(o, ["id", "label", "hint"], path, out);
    const id = o.id;
    if (typeof id !== "string") {
      out.push(
        `${at(path, "id")}: Invalid input: expected string, received ${receivedOf(id)}`,
      );
    } else if (!OWN_PERMISSION_ID_RE.test(id)) {
      out.push(`${at(path, "id")}: ${OWN_PERMISSION_ID_MESSAGE}`);
    } else if (seen.has(id)) {
      out.push(`${at(path, "id")}: repetido`);
    }
    if (typeof id === "string") seen.add(id);
    if (
      typeof o.label !== "string" ||
      o.label.length < 1 ||
      o.label.length > 200
    ) {
      out.push(
        `${at(path, "label")}: tiene que ser un texto de 1 a 200 caracteres`,
      );
    }
    if (
      o.hint !== undefined &&
      (typeof o.hint !== "string" || o.hint.length > 500)
    ) {
      out.push(
        `${at(path, "hint")}: tiene que ser un texto de hasta 500 caracteres`,
      );
    }
  });
}

function validateUi(ui: unknown, out: string[]): void {
  if (ui === undefined) return;
  if (!isObj(ui)) {
    out.push("ui: tiene que ser un objeto");
    return;
  }
  checkKeys(
    ui,
    ["routes", "modules", "subTabs", "dashboardWidgets", "themes"],
    "ui",
    out,
  );
  each(list(ui, "routes", "ui", out), "ui.routes", out, (r, p) => {
    checkKeys(r, ["path", "title", "type", "icon", "config"], p, out);
    str(r, "path", p, out);
    str(r, "title", p, out);
    oneOf(r, "type", ["table", "form", "custom", "dashboard"], p, out);
    str(r, "icon", p, out, false);
    if (r.config !== undefined && !isObj(r.config))
      out.push(`${p}.config: tiene que ser un objeto`);
  });
  each(list(ui, "modules", "ui", out), "ui.modules", out, (m, p) => {
    checkKeys(m, ["id", "label", "icon", "subTabs"], p, out);
    str(m, "id", p, out);
    str(m, "label", p, out);
    str(m, "icon", p, out);
    each(list(m, "subTabs", p, out), `${p}.subTabs`, out, (s, sp) => {
      checkKeys(s, ["label", "path", "icon"], sp, out);
      str(s, "label", sp, out);
      str(s, "path", sp, out);
      str(s, "icon", sp, out, false);
    });
  });
  each(list(ui, "subTabs", "ui", out), "ui.subTabs", out, (s, p) => {
    checkKeys(s, ["moduleId", "label", "path", "icon"], p, out);
    str(s, "moduleId", p, out);
    str(s, "label", p, out);
    str(s, "path", p, out);
    str(s, "icon", p, out, false);
  });
  each(
    list(ui, "dashboardWidgets", "ui", out),
    "ui.dashboardWidgets",
    out,
    (w, p) => {
      checkKeys(
        w,
        ["id", "title", "subtitle", "component", "size", "order"],
        p,
        out,
      );
      str(w, "id", p, out);
      str(w, "title", p, out);
      str(w, "subtitle", p, out, false);
      relPath(w, "component", p, out);
      if (w.size !== undefined)
        oneOf(w, "size", ["sm", "md", "lg", "full"], p, out);
      if (w.order !== undefined && typeof w.order !== "number") {
        out.push(`${p}.order: tiene que ser un número`);
      }
    },
  );
  each(list(ui, "themes", "ui", out), "ui.themes", out, (t, p) => {
    checkKeys(
      t,
      [
        "id",
        "label",
        "description",
        "colorPrimary",
        "colorAccent",
        "themeMode",
      ],
      p,
      out,
    );
    str(t, "id", p, out);
    str(t, "label", p, out);
    str(t, "description", p, out, false);
    str(t, "colorPrimary", p, out);
    str(t, "colorAccent", p, out);
    oneOf(t, "themeMode", ["light", "dark"], p, out);
  });
}

/** Valida un manifiesto v2. Devuelve todos los problemas (`ruta: mensaje`); vacío si es correcto. */
export function validateManifest(input: unknown): string[] {
  const out: string[] = [];
  if (!isObj(input)) return ["(raíz): el manifiesto tiene que ser un objeto"];
  checkKeys(input, ROOT_KEYS, "", out);
  if (input.manifestVersion !== 2) out.push("manifestVersion: tiene que ser 2");
  if (
    typeof input.id !== "string" ||
    input.id.length > 64 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.id)
  ) {
    out.push(
      "id: solo minúsculas, números y guiones, sin guion al inicio ni al final (máx. 64)",
    );
  }
  if (typeof input.version !== "string" || !SEMVER.test(input.version)) {
    out.push("version: tiene que ser semver MAYOR.MENOR.PARCHE[-pre]");
  }
  const parts =
    typeof input.engine === "string"
      ? input.engine.split(/\s+/).filter(Boolean)
      : [];
  if (parts.length === 0 || !parts.every((p) => COMPARATOR.test(p))) {
    out.push(
      'engine: tiene que ser uno o más comparadores (>=, >, <=, <, = o la versión sola) separados por espacios, p. ej. ">=1.0.0 <2.0.0"',
    );
  }
  for (const key of ["name", "description", "author", "logo"])
    str(input, key, "", out, false);

  if (input.runtime !== undefined) {
    if (!isObj(input.runtime)) out.push("runtime: tiene que ser un objeto");
    else {
      checkKeys(input.runtime, ["entry"], "runtime", out);
      relPath(input.runtime, "entry", "runtime", out);
    }
  }
  each(list(input, "permissions", "", out), "permissions", out, (p, path) => {
    checkKeys(p, ["path", "actions"], path, out);
    if (typeof p.path !== "string" || !p.path.startsWith("/")) {
      out.push(`${path}.path: tiene que empezar por "/"`);
    } else if (isPluginSpace(p.path.toLowerCase())) {
      // D82, como `requestedPermissionProblems` del servidor: los propios no se piden (ya los
      // tienes) y los de otro plugin no se pueden pedir.
      out.push(
        `${path}.path: ${p.path} es un permiso de plugin: no se pide en permissions`,
      );
    }
    if (
      !Array.isArray(p.actions) ||
      p.actions.length === 0 ||
      !p.actions.every((a) => a === "read" || a === "write" || a === "delete")
    ) {
      out.push(`${path}.actions: subconjunto no vacío de read, write, delete`);
    }
  });
  validateOwnPermissions(input, out);
  (list(input, "network", "", out) ?? []).forEach((h, i) => {
    if (typeof h !== "string" || !/^[a-z0-9.-]+$/i.test(h)) {
      out.push(`network.${i}: tiene que ser un nombre de host`);
    }
  });
  for (const key of ["events", "extensionPoints"]) {
    (list(input, key, "", out) ?? []).forEach((v, i) => {
      if (typeof v !== "string" || v === "")
        out.push(`${key}.${i}: tiene que ser un texto no vacío`);
    });
  }
  // Mismas reglas que `WORK_ID_RE` y `everyProblem` del servidor (`core/plugins/work/schedule.ts`).
  const seenJobs = new Set<string>();
  each(list(input, "jobs", "", out), "jobs", out, (j, path) => {
    checkKeys(j, ["id", "every"], path, out);
    workId(j, path, seenJobs, out);
    // Como el servidor: si no es un texto, zod falla antes de llegar a la regla de `every`.
    const problem = everyProblem(j.every);
    if (typeof j.every !== "string")
      out.push(
        `${path}.every: Invalid input: expected string, received ${receivedOf(j.every)}`,
      );
    else if (problem === "format")
      out.push(`${path}.every: formato: número y m, h o d`);
    else if (problem === "min") out.push(`${path}.every: como mínimo 5m`);
  });
  const seenSecrets = new Set<string>();
  each(list(input, "secrets", "", out), "secrets", out, (s, path) => {
    checkKeys(s, ["id", "kind", "label"], path, out);
    workId(s, path, seenSecrets, out);
    oneOf(s, "kind", ["text", "certificate"], path, out);
    str(s, "label", path, out);
  });
  const seenInbound = new Set<string>();
  each(list(input, "inbound", "", out), "inbound", out, (e, path) => {
    checkKeys(e, ["id"], path, out);
    workId(e, path, seenInbound, out);
  });
  if (input.outboundWebhooks !== undefined && typeof input.outboundWebhooks !== "boolean") {
    out.push("outboundWebhooks: tiene que ser true o false");
  }
  relPath(input, "migrations", "", out, false);
  if (input.minSchema !== undefined) {
    if (
      typeof input.minSchema !== "number" ||
      !Number.isSafeInteger(input.minSchema) ||
      input.minSchema < 0
    ) {
      out.push("minSchema: tiene que ser un entero mayor o igual que 0");
    } else if (input.minSchema > 0 && input.migrations === undefined) {
      out.push("minSchema: solo tiene sentido con migrations");
    }
  }
  validateUi(input.ui, out);
  return out;
}
