import React from 'react';
import type {
  FiscalConnector,
  LocalizationPack,
  PayrollCalculator,
  PluginLifecycleContext,
  PluginReportDefinition,
  TaxIdValidator,
  TaxResolver,
} from './localization';

// Solo los tipos: este entrypoint lo usa también código de navegador. El validador
// y el lector de paquetes, que usan `fs`, están en `@openfactu/plugin-sdk/localization`.
export type * from './localization';

// ── Hook Context (lo que recibe un hook al ejecutarse) ──

export interface HookContext {
  tenantId: string;
  db: any;
  data: any;
  user?: any;
  [key: string]: any;
}

export type HookHandler = (ctx: HookContext) => Promise<void> | void;

/**
 * Handler de una ruta propia (`routes.register`): `req` y `res` de Express. `req` trae
 * `tenantId`, `tenantClient` y `user` de quien llama. Lo que lance se responde con su
 * mensaje y el `statusCode` del error (500 si no lo trae).
 */
export type PluginRouteHandler = (req: any, res: any) => unknown | Promise<unknown>;

/** Cliente Drizzle de una empresa — tipado como `any` aquí porque este
 * paquete no depende de drizzle-orm; el runtime del server sí lo tipa por completo. */
export type PluginDrizzleClient = any;

/** Widget de dashboard que un plugin registra programáticamente desde init(). */
export interface PluginDashboardWidgetInput {
  id: string;
  title: string;
  subtitle?: string;
  /** Ruta relativa al componente ESM compilado del plugin, ej. "ui/MyWidget.js" (las fuentes no se empaquetan). */
  component: string;
  /** Tamaño en la grid de 4 columnas: sm=1, md=2, lg=3, full=4. Default: md. */
  size?: 'sm' | 'md' | 'lg' | 'full';
  /** Orden sugerido (menor = antes). Default: 100. */
  order?: number;
}

// ── Plugin Context (lo que recibe init()) ──

export type BatchKind = 'collection' | 'payment';

/** Un movimiento leído de un extracto. El importe, positivo si entra en la cuenta. */
export interface ParsedStatementLine {
  date: string;
  amount: number;
  valueDate?: string | null;
  description?: string | null;
  reference?: string | null;
  counterparty?: string | null;
  balance?: number | null;
}

/** Lee un formato de extracto. Lo que lance se le enseña a quien importa el fichero. */
export interface StatementParser {
  id: string;
  label: string;
  /** Extensiones que suele tener, sin punto. Solo orienta al elegir. */
  extensions?: string[];
  parse: (content: Buffer, fileName: string) => ParsedStatementLine[];
}

export interface BatchForExport {
  code: string;
  kind: BatchKind;
  chargeDate: string;
  total: number;
  createdAt: string;
  company: { name: string; taxId: string | null };
  account: {
    name: string;
    iban: string | null;
    swift: string | null;
    bankName: string | null;
    creditorId: string | null;
    currencyCode: string | null;
  };
  lines: Array<{
    id: string;
    partnerName: string;
    partnerTaxId: string | null;
    iban: string | null;
    swift: string | null;
    mandateRef: string | null;
    mandateDate: string | null;
    amount: number;
    dueDate: string;
    invoiceCode: string;
  }>;
}

/** Genera el fichero de una remesa. `validate` dice lo que le falta, en palabras de quien la prepara. */
export interface BatchExporter {
  id: string;
  label: string;
  kinds: BatchKind[];
  validate?: (batch: BatchForExport) => string[];
  generate: (batch: BatchForExport) => { fileName: string; contentType: string; content: string };
}

/** Lo que reciben los enganches de cobros en `data` (al anular, además `fromOrigin`). */
export interface PaymentHookData {
  id: string;
  kind: 'sales' | 'purchase';
  invoiceId: string;
  date: string;
  amount: number;
  currencyId: string | null;
  amountBase: number;
  paymentMethodId: string | null;
  bankAccountId: string | null;
  reference: string;
  source: string;
  sourceRef: string | null;
  notes: string | null;
  /** Solo al anular: lo deshace la conciliación o la remesa de la que nació el cobro. */
  fromOrigin?: boolean;
}

/** Los secretos y certificados que declara el manifiesto, de una empresa. */
export interface PluginSecretsAccessor {
  /** El texto puesto por la empresa, o null si no está. Lanza si no está declarado o es de otro tipo. */
  text(id: string): Promise<string | null>;
  /** Un certificado PFX y su contraseña, o null si no están puestos. */
  certificate(id: string): Promise<{ pfx: Buffer; passphrase: string } | null>;
}

export interface PluginJobContext {
  tenantId: string;
  jobId: string;
  /** El cliente de la empresa, sin transacción. */
  db: PluginDrizzleClient;
  secrets: PluginSecretsAccessor;
  /** Se aborta al vencer el tiempo límite (120 s por defecto). */
  signal: AbortSignal;
  /** Cuándo corrió la vez anterior en esta empresa (bien o mal), o null si es la primera. */
  lastRunAt: Date | null;
}

export type PluginJobHandler = (ctx: PluginJobContext) => Promise<void> | void;

/** Lo que un plugin pone en el PDF de un documento. */
export interface PdfContribution {
  /** Un QR por documento (el del primer contribuidor que lo dé): hasta 1.000 caracteres y 2.331 bytes en UTF-8. */
  qr?: { payload: string; title?: string; caption?: string };
  /** Hasta 10 textos por contribuidor y 10 en total por plugin. */
  texts?: string[];
}

export interface PdfContributorContext {
  tenantId: string;
  /** El cliente de la empresa (o la transacción de quien pide el PDF). */
  db: any;
  docType: string;
  /** La cabecera tal como está en la base (con sus campos `fiscal*` y `p_*`), más `docCode`. */
  document: any;
  /** Las líneas tal como están en la base. */
  lines: any[];
  /** Idioma del PDF. */
  locale: string;
}

export interface PdfContributor {
  id: string;
  /** Sin indicar, todos los tipos de documento. */
  docTypes?: string[];
  /** Si lanza, no termina a tiempo o se pasa de los límites, el PDF falla con 502 nombrando al plugin. */
  contribute(
    ctx: PdfContributorContext,
  ): Promise<PdfContribution | null | void> | PdfContribution | null | void;
}

/** Un aviso que llega a una entrada pública (`inbound`). */
export interface PluginInboundRequest {
  tenantId: string;
  /** El cuerpo tal cual llegó, para comprobar su firma. */
  rawBody: Buffer;
  /** Cabeceras en minúsculas. */
  headers: Record<string, string>;
}

export type PluginInboundHandler = (
  req: PluginInboundRequest,
) => Promise<{ status: number; body?: unknown }>;

/** Un cupón de descuento de la empresa (Ventas → Cupones). */
export interface CouponView {
  id: string;
  code: string;
  name: string;
  /** Porcentaje (0–100] o importe sin impuestos. */
  kind: 'percent' | 'amount';
  value: number;
  /** Cuántas cuotas de una suscripción lo llevan: una, unos meses o siempre. */
  duration: 'once' | 'repeating' | 'forever';
  durationMonths: number | null;
  validFrom: string | null;
  validUntil: string | null;
  maxRedemptions: number | null;
  /** Vacío: todos los artículos. */
  itemIds: string[];
  active: boolean;
  /** Cuándo se cambió por última vez: un plugin que lo copia a su pasarela lo compara. */
  updatedAt: string;
}

export interface DocumentSummary {
  id: string;
  docNum: number;
  status: string;
  total: number;
  paymentStatus: string;
}

export interface PartnerInput {
  name?: string;
  nif?: string | null;
  email?: string | null;
  phone?: string | null;
  countryCode?: string | null;
  groupCode?: string;
  paymentMethodCode?: string;
  paymentTermDays?: number;
  taxGroupCode?: string;
  documentTypeCode?: string;
  dunningExcluded?: boolean;
  billingAddress?: { street: string; city: string; zipCode: string; country: string; countryCode: string };
}

export interface ContactInput {
  id?: string;
  name?: string;
  role?: string | null;
  email?: string | null;
  phone?: string | null;
  isMain?: boolean;
}

export interface PluginContext {
  /**
   * Quién es: `id` es el identificador interno del paquete (la shortId, también en las
   * URL), `name` el `id` del manifiesto, `version` su versión y `versionKey` la clave de
   * esta versión (`<versión>-<hash8>`, o `dev` para la copia de desarrollo).
   */
  plugin: { id: string; name: string; version: string; versionKey: string };
  /**
   * Rutas propias, en `/api/p/<plugin.id>/<ruta>`: `register('GET /resumen', '/items', handler)`.
   * El método es obligatorio (GET, POST, PUT, PATCH o DELETE). El permiso es uno del catálogo de
   * Keirost que un plugin puede tener (los de usuarios, tokens, plugins, webhooks… lanzan) o uno
   * propio que declaras en `ownPermissions` (`names.permission('aprobar')`). Cada petición lo
   * comprueba antes de llegar al handler: la persona tiene que tenerlo y, si es del núcleo, la
   * empresa te lo tiene que haber concedido para esa acción (si no, 403
   * `PLUGIN_PERMISSION_NOT_GRANTED`); pídelo en `permissions`. Un token de API (`tk_…`) no entra
   * (403 `PLUGIN_ROUTE_TOKEN_FORBIDDEN`). No hay rutas públicas. Cada empresa llega a las de la
   * versión que tiene activa.
   */
  routes: {
    register: (route: string, permission: string, handler: PluginRouteHandler) => void;
  };
  /**
   * Nombres de tus tablas y campos en este servidor: la `shortId` (`plugin.id`) no se conoce
   * hasta instalar. `table('notas')` es `pt_<shortId>_notas` y `field('codigo')`,
   * `p_<shortId>_codigo`; lanzan si el nombre no vale. Las tablas y los campos los crean las
   * migraciones de la versión (`migrations/`, ver el README), en cada empresa que la activa.
   */
  names: {
    table: (name: string) => string;
    field: (name: string) => string;
    /** `permission('aprobar')` es `/p/<shortId>/aprobar`; lanza si `ownPermissions` no lo declara. */
    permission: (id: string) => string;
  };
  /** Solo se ejecutan en las empresas que tienen activa esta versión. */
  hooks: {
    register: (event: string, handler: HookHandler) => void;
  };
  /**
   * Además de los enganches y `register`, los servicios del motor en proceso (sin HTTP), solo en
   * empresas con esta versión activa.
   */
  documents: {
    /** Borrador con el motor. Sin serie, la de su fecha; con `seriesPrefix`, la de ese prefijo. */
    create: (
      tenantId: string,
      docType: "SINV" | "PINV" | "SO" | "PO" | "SDN" | "PDN",
      body: Record<string, unknown> & { seriesPrefix?: string },
    ) => Promise<{ id: string; docNum: number }>;
    /** Asienta un borrador (asiento, impuestos, bloqueo y conectores fiscales). */
    post: (tenantId: string, docType: "SINV" | "PINV", id: string) => Promise<void>;
    /** Cancela un borrador; uno emitido se corrige con su abono (409 `NOT_A_DRAFT`). */
    cancelDraft: (tenantId: string, docType: "SINV" | "PINV", id: string, reason: string) => Promise<void>;
    /** La factura con esa referencia externa que no está cancelada, o null. */
    findByExternalRef: (
      tenantId: string,
      docType: "SINV" | "PINV",
      ref: string,
    ) => Promise<DocumentSummary | null>;
    /**
     * Abono entero, asentado y repetible. Con `seriesPrefix`, a esa serie del periodo abierto o
     * 409 `RECTIFY_SERIES_MISSING` sin crear nada.
     */
    creditFull: (
      tenantId: string,
      invoiceId: string,
      opts: { reason: string; seriesPrefix?: string },
    ) => Promise<DocumentSummary>;
    /**
     * Manda por correo una factura emitida, con su PDF y el correo de la empresa (Ajustes →
     * Correo): al email del interlocutor, o a `to`. 409 `DOCUMENT_NOT_ISSUED` (borrador o
     * cancelada), `PARTNER_NO_EMAIL` o `DOCUMENT_PDF_UNAVAILABLE`; 502 `MAIL_SEND_FAILED`.
     */
    send: (
      tenantId: string,
      docType: "SINV" | "PINV",
      id: string,
      opts?: { to?: string; subject?: string; text?: string },
    ) => Promise<void>;
    onBeforeCreate: (tableName: string, handler: HookHandler) => void;
    onAfterCreate: (tableName: string, handler: HookHandler) => void;
    /** Antes de asentar. Lanza para impedirlo. Dentro de la transacción. */
    onBeforePost: (tableName: string, handler: HookHandler) => void;
    /** Ya asentado y con su asiento generado. Un fallo aquí no deshace nada. */
    onAfterPost: (tableName: string, handler: HookHandler) => void;
    /** Antes de cancelar. Lanza para impedirlo. Dentro de la transacción. */
    onBeforeCancel: (tableName: string, handler: HookHandler) => void;
    /** Ya cancelado, dentro de la transacción. */
    onAfterCancel: (tableName: string, handler: HookHandler) => void;
    /**
     * Registra un tipo de documento nuevo con todo el flujo genérico. Sus tablas las crea una
     * migración (`createTable`) y se referencian con `pgTable(names.table('…'), …)`.
     */
    register: (config: any) => void;
  };
  /**
   * Cobros y pagos de facturas, vengan de donde vengan (la API, una conciliación, una remesa o
   * `factuApi`). Los cuatro corren dentro de la transacción del cobro: lanzar en cualquiera lo
   * deshace todo (a quien cobra le llega como 422 `PAYMENT_HOOK_FAILED` con tu nombre, o con tu
   * `statusCode` y `code` si los traes). Aplicar un abono no es un cobro y no los dispara.
   */
  payments: {
    /**
     * Registra un cobro de una factura de venta (o lo devuelto de un abono, en negativo), con su
     * asiento y sin pasar de lo pendiente. `paymentMethodCode` por código.
     */
    register: (
      tenantId: string,
      invoiceId: string,
      p: { date: string; amount: number; reference: string; paymentMethodCode?: string },
    ) => Promise<{ id: string }>;
    /** Antes de guardar un cobro. Lanza para impedirlo. */
    onBeforeCreate: (handler: HookHandler) => void;
    /** Ya guardado con su asiento; lanzar lo deshace. `ctx.data` es `PaymentHookData`. */
    onAfterCreate: (handler: HookHandler) => void;
    /** Antes de anularlo. Lanza para impedirlo. */
    onBeforeCancel: (handler: HookHandler) => void;
    /** Ya anulado, con su contra-asiento; lanzar lo deshace. */
    onAfterCancel: (handler: HookHandler) => void;
  };
  /**
   * Los secretos y certificados que declara el manifiesto (`secrets`), puestos por la empresa en
   * Aplicaciones. Nunca salen por la API ni viajan en las copias.
   */
  secrets: {
    /** Solo empresas con esta versión activa; con otra, lanza. */
    forTenant: (tenantId: string) => PluginSecretsAccessor;
  };
  /**
   * Tareas periódicas que declara el manifiesto (`jobs: [{ id, every }]`, como mínimo `5m`).
   * `register` con un `id` que no está en el manifiesto, o dos veces el mismo, lanza. Corre en
   * cada empresa con esta versión activa, nunca dos a la vez en la misma, con tiempo límite y
   * `signal`. Un fallo espera a la vuelta siguiente.
   */
  jobs: {
    register: (id: string, handler: PluginJobHandler) => void;
    /** Que la tarea `id` corra en cuanto pueda en esa empresa (p. ej. tras guardar un webhook). */
    runSoon: (tenantId: string, id: string) => Promise<void>;
  };
  /**
   * Entradas públicas (webhooks) que declara el manifiesto (`inbound: [{ id }]`): un proveedor
   * avisa, sin sesión, a `POST /api/hooks/<shortId>/<tenantId>/<id>`. El handler recibe el cuerpo
   * en bruto (para comprobar su firma) y responde `{ status, body }`. Hasta 1 MB y 60 por minuto.
   */
  inbound: {
    register: (id: string, handler: PluginInboundHandler) => void;
  };
  /**
   * Interlocutores con las reglas de la pantalla: código del contador de su grupo, valores por
   * defecto por código e identificación fiscal única (409 `PARTNER_NIF_TAKEN` con `partnerId`).
   */
  partners: {
    find: (tenantId: string, by: { nif: string }) => Promise<{ id: string; code: string } | null>;
    create: (tenantId: string, body: PartnerInput & { code?: string }) => Promise<{ id: string; code: string }>;
    update: (tenantId: string, id: string, body: PartnerInput) => Promise<void>;
    /** Sin `id` se crea (con nombre); con `id` se pone al día solo ese. `isMain` se lo quita a los demás. */
    upsertContact: (tenantId: string, partnerId: string, contact: ContactInput) => Promise<{ id: string }>;
  };
  /** Avisos a los administradores de la empresa. */
  notify: {
    admins: (tenantId: string, title: string, body?: string) => Promise<void>;
  };
  /**
   * Los cupones de la empresa. `check` dice si un código vale para unos artículos (o el motivo:
   * `COUPON_NOT_FOUND`, `COUPON_EXPIRED`, `COUPON_EXHAUSTED`…), sin cliente: el uso por cliente lo
   * cuenta Keirost al asentar la factura. Una factura que el plugin crea con `couponId` (ya
   * aplicado por su pasarela, con el descuento en `discountAmount` de sus líneas) lo lleva y lo
   * cuenta igual.
   */
  coupons: {
    check: (
      tenantId: string,
      code: string,
      opts: { itemIds: string[]; date?: string },
    ) => Promise<{ coupon: CouponView } | { problem: string }>;
    get: (tenantId: string, id: string) => Promise<CouponView | null>;
  };
  /**
   * Avisos firmados a una dirección que pone la empresa (`outboundWebhooks: true` en el
   * manifiesto): https y pública, con `x-keirost-signature: sha256=<HMAC del cuerpo>` hecho con el
   * secreto `secretId`, en orden, al menos una vez y con reintentos. La misma `key`, una vez.
   */
  outbound: {
    enqueue: (
      tenantId: string,
      notice: { url: string; secretId: string; event: string; body: unknown; key?: string },
    ) => Promise<{ id: string; created: boolean }>;
  };
  /**
   * Lo que el plugin pone en el PDF de los documentos: un QR y textos, que las plantillas de
   * fábrica pintan arriba.
   */
  pdf: {
    registerContributor: (contributor: PdfContributor) => void;
  };
  /** Registra adapters de transportista. */
  carriers: {
    register: (adapter: any) => void;
  };
  /** Normativa desde código. Lo habitual es declararla en `data/` y no llamar a esto. */
  localization: {
    register: (pack: LocalizationPack) => void;
  };
  /** Reglas de impuestos por línea. Devolver null deja el cálculo estándar. */
  taxes: {
    registerResolver: (resolver: TaxResolver) => void;
  };
  /** Comprobación de la identificación fiscal de un país, además del formato básico. */
  taxIds: {
    registerValidator: (country: string, validate: TaxIdValidator) => void;
  };
  /** Cálculo de nómina propio. Recibe el resultado estándar para ajustarlo. */
  payroll: {
    registerCalculator: (calculator: PayrollCalculator) => void;
  };
  /** Informes legales: aparecen en el catálogo de informes, con PDF neutro. */
  reports: {
    register: (definition: PluginReportDefinition) => void;
  };
  /** Objetos propios a los que se puede enlazar un campo de usuario. */
  linkableObjects: {
    register: (object: {
      id: string;
      label: string;
      table: string;
      display: string[];
      search: string[];
      permissionPath: string;
      route: string;
    }) => void;
  };
  /** Formatos de los bancos: leer extractos y generar el fichero de una remesa. */
  bankFormats: {
    registerStatementParser: (parser: StatementParser) => void;
    registerBatchExporter: (exporter: BatchExporter) => void;
  };
  /**
   * Firma, encadenado y envío a la administración. `onPost` no llama a la red: prepara lo que hay
   * que enviar y lo devuelve en `submission`; la cola lo envía después con `submit`.
   */
  fiscal: {
    registerConnector: (connector: FiscalConnector) => void;
  };
  /**
   * Traducciones. Lo habitual es dejarlas en `i18n/<idioma>.json`, que se cargan
   * solas; desde aquí se pueden leer en el servidor.
   */
  i18n: {
    /** Traduce una clave de este plugin. Si no existe, devuelve el texto tal cual. */
    t: (locale: string, key: string, vars?: Record<string, string | number>) => string;
    register: (locale: string, catalog: Record<string, unknown>) => void;
  };
  /** Avisos cuando una empresa activa o desactiva este plugin. */
  lifecycle: {
    onActivate: (handler: (ctx: PluginLifecycleContext) => Promise<void> | void) => void;
    onDeactivate: (handler: (ctx: PluginLifecycleContext) => Promise<void> | void) => void;
  };
  /** Crear documentos con toda la lógica de negocio; solo en empresas con esta versión activa. */
  factuApi: PluginFactuApi;
  /**
   * La `/api` de este servidor, la misma que usa la web, con un token propio del plugin que se
   * emite en cada llamada. `forTenant(tenantId)` actúa en segundo plano: solo lo concedido al
   * plugin y sus permisos propios. `forRequest(req)` actúa por quien hizo la petición de una ruta
   * propia de esta versión (`req` tal cual lo recibió el handler): la intersección de lo del plugin
   * y lo de esa persona. Con una petición fabricada, de otra versión, de otro plugin o de un token
   * de API lanza `PLUGIN_API_NO_ACTOR`. Las dos, y cada llamada de un cliente guardado, lanzan
   * `PLUGIN_TENANT_NOT_ACTIVE` si la empresa no tiene activa esta versión.
   *
   * Cada llamada recibe una ruta que empieza por `/api/` y devuelve `{ status, ok, data }`: un
   * 4xx/5xx no lanza. Lanza `PLUGIN_API_UNAVAILABLE` con una ruta fuera de `/api/` o si el
   * servidor aún no escucha, y `PLUGIN_API_FAILED` por un fallo de red o el tiempo límite.
   * No lo uses dentro de la transacción de un enganche: usa el `db` que recibe.
   */
  api: {
    forTenant: (tenantId: string) => PluginApiClient;
    forRequest: (req: any) => PluginApiClient;
  };
  /**
   * Acceso directo a la base de datos, sin necesidad de registrar un hook.
   * `forTenant` es la única vía para datos de un tenant — siempre resuelve
   * el schema físico a través de la tabla Tenant, nunca acepta un nombre de
   * schema arbitrario (evitando fugas entre tenants).
   */
  db: {
    /**
     * Resuelve tenantId → schema del tenant → cliente Drizzle. Solo para empresas que tienen
     * activa esta versión del plugin; con cualquier otra, lanza.
     */
    forTenant: (tenantId: string) => Promise<PluginDrizzleClient>;
    /** Módulo de schema tipado del server — tipado `any` en este paquete standalone. */
    schema: any;
    /**
     * Operadores de Drizzle (`eq`, `and`, `gte`...). Se toman de aquí, sin
     * instalar `drizzle-orm` en el plugin: tienen que ser los del servidor.
     */
    ops: {
      and: (...conds: any[]) => any;
      or: (...conds: any[]) => any;
      eq: (a: any, b: any) => any;
      ne: (a: any, b: any) => any;
      gte: (a: any, b: any) => any;
      lte: (a: any, b: any) => any;
      inArray: (a: any, b: any[]) => any;
      isNull: (a: any) => any;
      isNotNull: (a: any) => any;
      asc: (a: any) => any;
      desc: (a: any) => any;
      sql: any;
    };
  };
  /** Registro programático de UI, alternativa a declarar todo en manifest.json. */
  widgets: {
    /** Registra (o actualiza, por id) un widget de dashboard para este plugin. */
    registerDashboard: (widget: PluginDashboardWidgetInput) => void;
  };
  /**
   * Registra tools de chat de IA (Keiro) propias del plugin — "skills" sin
   * tocar el core, igual que hooks/carriers/widgets.
   */
  aiTools: {
    /** Registra una tool de chat de IA (Vercel AI SDK `tool()`). La factory
     * recibe el contexto por-request (tenant, usuario) y debe devolver el
     * resultado de `tool({...})` del paquete `ai`. Tipado `any` aquí porque
     * este SDK standalone no depende de `ai`/`zod`; el runtime del server
     * valida la forma real contra su propio `ChatToolContext`. */
    register: (name: string, factory: (ctx: AiChatToolContext) => any) => void;
  };
}

// ── Atajos de tipos, para el código del plugin que vive fuera de init() ──

/** `names` del contexto: `table`, `field` y `permission`. */
export type PluginNames = PluginContext['names'];
/** `db` del contexto: `forTenant`, `schema` y `ops`. */
export type PluginDb = PluginContext['db'];
/** El `sql` de `db.ops` (el de Drizzle del servidor). */
export type PluginSql = PluginDb['ops']['sql'];

// Ayudantes de consulta: rows() y firstRow().
export * from './db';

/** Contexto por-request que recibe la factory de `aiTools.register` — mismo
 * shape que `ChatToolContext` del server (tools/util.ts), tipado aquí de
 * forma standalone porque este paquete no depende de drizzle-orm. */
export interface AiChatToolContext {
  tenantClient: PluginDrizzleClient;
  tenantId: string;
  tenantSchema: string;
  user: any;
  apiBase?: string;
}

// ─────────────────────────────────────────────────────────────────
// FactuApi — superficie completa expuesta a plugins
// ─────────────────────────────────────────────────────────────────

/** Tipo de documento de negocio. */
export type DocType = 'SINV' | 'PINV' | 'SO' | 'PO' | 'SDN' | 'PDN' | (string & {});

/** Origen de un asiento contable. */
export type JournalSource =
  | 'manual'
  | 'sales_invoice'
  | 'purchase_invoice'
  | 'payment'
  | 'payroll'
  | 'period_close'
  | 'period_open'
  | 'reversal';

export interface JournalLineInput {
  accountId: string;
  debit?: number | string;
  credit?: number | string;
  description?: string | null;
  costCenterId?: string | null;
  profitCenterId?: string | null;
  internalOrderId?: string | null;
  partnerId?: string | null;
  taxId?: string | null;
  currency?: string;
  exchangeRate?: number | string;
}

export interface JournalEntry {
  id: string;
  date: Date | string;
  periodId: string;
  description: string | null;
  source: JournalSource;
  sourceDocumentId: string | null;
  addLine(line: JournalLineInput): JournalEntry;
  readonly lines: readonly JournalLineInput[];
  save(db: any, userId?: string | null): Promise<{ id: string }>;
}

export interface DiLine {
  itemId: string;
  quantity: number;
  price: number;
  taxGroupId: string;
  warehouseId?: string;
  zoneId?: string;
  uomId?: string;
  uomFactor?: number;
  batchDetails?: Array<{
    batchNum: string;
    quantity: number;
    expiryDate?: Date;
    zoneId?: string;
  }>;
  pluginData?: Record<string, any>;
  costCenterId?: string | null;
  profitCenterId?: string | null;
  internalOrderId?: string | null;
  [key: string]: any;
}

export interface DiDocument {
  readonly id: string;
  readonly docType: DocType;
  partnerId: string;
  seriesId: string;
  periodId: string;
  date: Date | string;
  warehouseId?: string;
  billToAddress?: string;
  shipToAddress?: string;
  deliveryDate?: Date | string;
  orderId?: string;
  customFields: Record<string, any>;
  addLine(line: DiLine): DiDocument;
  readonly lines: readonly DiLine[];
  save(tenantId: string, db: any, user: any): Promise<{ id: string; docNum: number }>;
}

export interface PeriodClosePreview {
  period: any;
  blockers: string[];
  regularizationLines: JournalLineInput[];
  resultAmount: number;
  nextPeriodCode: string;
  nextPeriodStart: string;
  nextPeriodEnd: string;
  openingLines: JournalLineInput[];
}

export interface FactuApiTransaction {
  readonly tenantId: string;
  readonly db: any;
  readonly user: any;

  // ── Factory de documentos ──
  salesInvoice(): DiDocument;
  purchaseInvoice(): DiDocument;
  salesOrder(): DiDocument;
  purchaseOrder(): DiDocument;
  salesDeliveryNote(): DiDocument;
  purchaseDeliveryNote(): DiDocument;
  create(docType: DocType): DiDocument;
  save(doc: DiDocument): Promise<{ id: string; docNum: number }>;

  // ── Consultas de maestros ──
  getPartner(idOrCode: string): Promise<any | null>;
  getPartners(): Promise<any[]>;
  getItem(idOrCode: string): Promise<any | null>;
  getItems(): Promise<any[]>;
  getCategories(): Promise<any[]>;
  getWarehouses(): Promise<any[]>;
  getSeries(docType?: string): Promise<any[]>;
  getTaxGroups(): Promise<any[]>;
  getCurrencies(): Promise<any[]>;
  getPaymentMethods(): Promise<any[]>;
  getPaymentTerms(): Promise<any[]>;
  getDocumentTypes(): Promise<any[]>;
  getOpenPeriods(): Promise<any[]>;
  getPeriods(): Promise<any[]>;

  // ── Plan contable / analítica ──
  getChartOfAccounts(): Promise<any[]>;
  getAccount(idOrCode: string): Promise<any | null>;
  getCostCenter(idOrCode: string): Promise<any | null>;
  getProfitCenter(idOrCode: string): Promise<any | null>;
  getInternalOrder(idOrCode: string): Promise<any | null>;
  getDimensionRule(accountId: string): Promise<any | null>;

  // ── Asientos contables ──
  journalEntry(): JournalEntry;
  postJournalEntry(entryId: string): Promise<void>;
  reverseJournalEntry(entryId: string, description?: string): Promise<{ reversalId: string }>;
  resolveAccount(kind: string, key?: string | null): Promise<string | null>;
  createEntryFromSalesInvoice(invoice: any, lines?: any[]): Promise<{ id: string } | null>;
  createEntryFromPurchaseInvoice(invoice: any, lines?: any[]): Promise<{ id: string } | null>;
  createEntryFromPayment(
    payment: any,
    invoice: { id: string; partnerId: string; periodId: string; docNum?: number },
    direction: 'sales' | 'purchase',
  ): Promise<{ id: string } | null>;

  // ── Cierre de período ──
  previewPeriodClose(periodId: string): Promise<PeriodClosePreview>;
  closePeriod(periodId: string): Promise<{
    regularizationEntryId: string | null;
    nextPeriodId: string;
    openingEntryId: string | null;
  }>;

  // ── RRHH ──
  getEmployees(): Promise<any[]>;
  getEmployee(idOrCode: string): Promise<any | null>;
  getDepartment(idOrCode: string): Promise<any | null>;
  approvePayroll(payrollId: string, periodId?: string): Promise<{ id: string } | null>;

  // ── RRHH avanzado ──
  getContracts(opts?: { employeeId?: string; activeOnly?: boolean }): Promise<any[]>;
  getPayrollConcepts(opts?: { activeOnly?: boolean }): Promise<any[]>;
  getPayrolls(opts?: { employeeId?: string; year?: number; month?: number }): Promise<any[]>;
  getPayroll(id: string): Promise<any | null>;
  addPayrollLine(
    payrollId: string,
    line: {
      conceptId?: string | null;
      concept: string;
      type: 'earning' | 'deduction' | 'employer_cost';
      quantity?: number | null;
      rate?: number | null;
      baseAmount?: number | null;
      amount: number;
      accountId?: string | null;
    },
  ): Promise<any>;
  getTimeclockEntries(opts?: {
    employeeId?: string;
    from?: Date | string;
    to?: Date | string;
    kind?: 'in' | 'out' | 'break_start' | 'break_end';
  }): Promise<any[]>;
  addTimeclockEntry(entry: {
    employeeId: string;
    kind: 'in' | 'out' | 'break_start' | 'break_end';
    at?: Date | string;
    source?: 'web' | 'kiosk' | 'admin';
    notes?: string;
  }): Promise<any>;
  getShiftAssignments(opts?: { employeeId?: string; from?: string; to?: string }): Promise<any[]>;
  getShiftTemplates(): Promise<any[]>;
  getIncidentTypes(): Promise<any[]>;
  getIncidents(opts?: {
    employeeId?: string;
    status?: 'pending' | 'approved' | 'rejected' | 'covered';
    from?: Date | string;
    to?: Date | string;
  }): Promise<any[]>;
  getCollectiveAgreements(): Promise<any[]>;
  getEvaluations(opts?: { cycleId?: string; employeeId?: string }): Promise<any[]>;
  getObjectives(opts?: { employeeId?: string; status?: string }): Promise<any[]>;
  getCommissionRules(): Promise<any[]>;
  getCommissionAccruals(opts?: {
    employeeId?: string;
    status?: 'pending' | 'paid' | 'cancelled';
    year?: number;
    month?: number;
  }): Promise<any[]>;

  // ── Tareas y Proyectos ──
  getTasks(opts?: {
    assigneeId?: string;
    status?: string;
    projectId?: string;
  }): Promise<any[]>;
  createTask(task: {
    title: string;
    description?: string;
    status?: string;
    priority?: string;
    assigneeId?: string;
    internalOrderId?: string;
    departmentId?: string;
    startDate?: string;
    dueDate?: string;
    estimatedHours?: number;
  }): Promise<any>;
  updateTask(id: string, patch: Record<string, any>): Promise<any>;
  getGantt(opts?: { from?: string; to?: string; projectId?: string }): Promise<{
    tasks: any[];
    dependencies: any[];
  }>;

  // ── Pagos ──
  registerPayment(opts: {
    invoiceId: string;
    direction: 'sales' | 'purchase';
    amount: number;
    date?: Date | string;
    reference: string;
    paymentMethodId?: string | null;
    notes?: string | null;
  }): Promise<{ id: string; journalEntryId: string | null }>;
}

/**
 * La FactuAPI que recibe un plugin en `ctx.factuApi`: crear documentos con el cliente de una
 * empresa que el plugin ya tiene (`req.tenantClient` en una ruta, `ctx.db` en un hook o un
 * informe). Todo lo que recibe una empresa (`transaction`, `connect` y el `save` de cada
 * documento) lanza si esa empresa no tiene activa esta versión del plugin. No trae listado de
 * empresas, login, sesiones ni cierre de conexiones.
 */
export interface PluginFactuApi {
  create(docType: DocType): DiDocument;
  salesInvoice(): DiDocument;
  purchaseInvoice(): DiDocument;
  salesOrder(): DiDocument;
  purchaseOrder(): DiDocument;
  salesDeliveryNote(): DiDocument;
  purchaseDeliveryNote(): DiDocument;
  /** Ejecuta un callback en una transacción atómica del cliente `db`. */
  transaction<T>(
    tenantId: string,
    db: any,
    user: any,
    fn: (tx: FactuApiTransaction) => Promise<T>,
  ): Promise<T>;
  /** Acceso sin transacción explícita, con el cliente `db`. */
  connect(tenantId: string, db: any, user: any): FactuApiTransaction;
}

/**
 * La FactuAPI completa del servidor, para scripts que se ejecutan junto a él (no la recibe
 * un plugin: lo suyo es `PluginFactuApi`).
 */
export interface FactuApi extends PluginFactuApi {
  getTenants(): Promise<any[]>;
  getTenant(tenantId: string): Promise<any | null>;
  getTenantByName(name: string): Promise<any | null>;
  getTenantDb(tenantId: string): Promise<any>;
  login(emailOrUsername: string, password: string): Promise<{
    user: any;
    tenants: Array<{ tenantId: string; tenantName: string; role: string; permissions: any }>;
    token: string;
  }>;
  session(
    emailOrUsername: string,
    password: string,
    tenantName?: string,
  ): Promise<{
    tenantId: string;
    tenantName: string;
    db: any;
    user: any;
    token: string;
    api: FactuApiTransaction;
  }>;
  disconnect(): Promise<void>;
}

export type PluginInit = (context: PluginContext) => void | Promise<void>;

// ── Manifest ──

export interface PluginRoute {
  path: string;
  title: string;
  type: 'table' | 'form' | 'custom' | 'dashboard';
  icon?: string;
  config?: any;
}

/** @deprecated Usa `modules` o `subTabs` en `ui`. Se mantiene por compatibilidad. */
export interface PluginMenuItem {
  label: string;
  path: string;
  icon: string;
}

/**
 * Sub-tab inyectada dentro de un módulo del navbar (core o de otro plugin).
 * Aparece como pestaña horizontal en la topbar cuando el módulo está activo.
 */
export interface PluginSubTab {
  /** ID del módulo donde inyectar (core: home, inventory, sales, purchases, accounting, plugins, settings, o el id de un módulo de otro plugin). */
  moduleId: string;
  label: string;
  path: string;
  /** Nombre de un icono de lucide-react. Opcional. */
  icon?: string;
}

/**
 * Módulo top-level registrado por un plugin. Aparece como icono nuevo en el sidebar.
 */
export interface PluginModule {
  id: string;
  label: string;
  /** Nombre de un icono de lucide-react (ej: "Tag", "Briefcase"). */
  icon: string;
  /** Sub-tabs propios de este módulo. */
  subTabs?: Array<Omit<PluginSubTab, 'moduleId'>>;
}

/** Widget de dashboard declarado estáticamente en manifest.json. Mismo shape que
 * `PluginDashboardWidgetInput` (la variante que se registra por código desde init()). */
export type PluginDashboardWidget = PluginDashboardWidgetInput;

export interface PluginThemePreset {
  id: string;
  label: string;
  description?: string;
  colorPrimary: string;
  colorAccent: string;
  themeMode: 'light' | 'dark';
}

/** Manifiesto v2 (para validarlo, `@openfactu/plugin-sdk/manifest`). */
export type { PluginManifestV2, PluginUiManifest } from './manifest';
export type PluginManifest = import('./manifest').PluginManifestV2;

// ── Tablas del ERP ──

export type CoreTableName =
  | 'SalesInvoice' | 'SalesOrder' | 'SalesDeliveryNote'
  | 'PurchaseInvoice' | 'PurchaseOrder' | 'PurchaseDeliveryNote'
  | 'SalesInvoiceLine' | 'SalesOrderLine' | 'SalesDeliveryNoteLine'
  | 'PurchaseInvoiceLine' | 'PurchaseOrderLine' | 'PurchaseDeliveryNoteLine'
  | 'BusinessPartner' | 'Item' | 'Warehouse' | 'WarehouseZone'
  | 'Category' | 'UnitOfMeasure' | 'AccountingPeriod' | 'DocumentSeries'
  // Contabilidad avanzada
  | 'ChartOfAccount' | 'CostCenter' | 'ProfitCenter' | 'InternalOrder' | 'DimensionRule'
  | 'JournalEntry' | 'JournalEntryLine' | 'AccountMapping'
  // RRHH
  | 'Employee' | 'Department' | 'Position' | 'Contract'
  | 'Payroll' | 'PayrollLine' | 'Leave';

// ── Hooks disponibles ──

export type DocumentType =
  | 'salesInvoice' | 'purchaseInvoice'
  | 'salesOrder' | 'purchaseOrder'
  | 'salesDeliveryNote' | 'purchaseDeliveryNote';

export type HookEvent =
  | `${DocumentType}.${'beforeCreate' | 'afterCreate' | 'posted'}`
  | `${'items' | 'partners'}.list.afterFetch`
  | `journalEntry.${'posted' | 'reversed'}`
  | `payroll.approved`
  | `period.${'closed' | 'opened'}`
  | `payment.${'created' | 'deleted'}`
  | `shipment.${'created' | 'packed' | 'dispatched' | 'delivered' | 'received' | 'exception'}`
  | `picking.${'started' | 'taskUpdated' | 'completed'}`
  | `route.${'started' | 'completed' | 'stopVisited'}`;

/**
 * Contexto que reciben los handlers de `<entity>.list.afterFetch`.
 * El plugin puede mutar `rows` o devolver un array nuevo.
 */
export interface ListFetchContext<T = any> extends HookContext {
  entity: 'items' | 'partners' | string;
  filters: Record<string, any>;
  rows: T[];
}

// ── UI Components (tipos para IntelliSense) ──

export type OpenFactuComponent<P = {}> = React.FC<P>;

export interface UIComponents {
  Button: React.FC<any>;
  Card: React.FC<any>;
  Table: React.FC<any>;
  Badge: React.FC<any>;
  Input: React.FC<any>;
  Loader: React.FC<any>;
  Modal: React.FC<any>;
  useToast: () => {
    success: (msg: string) => void;
    error: (msg: string) => void;
    info: (msg: string) => void;
    warning: (msg: string) => void;
  };
}

// ── Re-exports para compatibilidad ──

/** @deprecated Usa PluginContext */
export type PluginServerContext = PluginContext;
/** @deprecated Usa PluginInit */
export type PluginInitFunction = PluginInit;
/** @deprecated Usa PluginManifest */
export type OpenFactuPluginManifest = PluginManifest;
export type FieldType = 'TEXT' | 'INTEGER' | 'DECIMAL' | 'BOOLEAN' | 'JSONB';
export interface InjectedField {
  pluginId: string;
  tableName: CoreTableName | string;
  fieldName: string;
  fieldType: FieldType;
  label: string;
}

/** Respuesta de `ctx.api`: un 4xx/5xx llega aquí, no como excepción. */
export interface PluginApiResponse<T = any> {
  status: number;
  ok: boolean;
  data: T;
}

/** Cliente de `ctx.api` para una empresa. */
export interface PluginApiClient {
  get<T = any>(
    path: string,
    query?: Record<string, string | number | boolean>,
  ): Promise<PluginApiResponse<T>>;
  post<T = any>(path: string, body?: unknown): Promise<PluginApiResponse<T>>;
  put<T = any>(path: string, body?: unknown): Promise<PluginApiResponse<T>>;
  patch<T = any>(path: string, body?: unknown): Promise<PluginApiResponse<T>>;
  delete<T = any>(path: string): Promise<PluginApiResponse<T>>;
}
