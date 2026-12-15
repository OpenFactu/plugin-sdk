# @openfactu/plugin-sdk

SDK oficial para desarrollar plugins de [OpenFactu](https://github.com/AngelAcedo12/OpenFactu).

## Instalacion

```bash
npm install @openfactu/plugin-sdk
```

> **0.6.0 quita `app` y `db.public`; las rutas van con `routes.register`.** Cada ruta lleva
> método y permiso (`routes.register('GET /estado', '/items', handler)`) y se sirve en
> `/api/p/<plugin.id>/estado`, para cada empresa con su versión. `migration` desaparece: las
> tablas y los campos propios se declaran en `migrations/` (ver [Migraciones](#migraciones)) y
> se aplican en cada empresa que activa la versión; `names` da sus nombres en el servidor.
> `db.forTenant` solo da empresas que tienen el plugin activo.
> `factuApi` es ahora `PluginFactuApi`: crea documentos con el cliente de la empresa que ya
> tienes (`req.tenantClient`, `ctx.db`), solo en empresas con el plugin activo, y ya no trae
> `getTenants`, `getTenant`, `getTenantByName`, `getTenantDb`, `login`, `session` ni `disconnect`.

## Inicio rapido

```typescript
import type { PluginContext, HookContext } from '@openfactu/plugin-sdk';
import { tool } from 'ai';
import { z } from 'zod';

export const init = async ({ names, documents, routes, db, widgets, aiTools }: PluginContext) => {
  // El campo de puntos lo crea una migración (`migrations/001_puntos.json`, ver «Migraciones»):
  // aquí solo se usa su nombre, que lleva la shortId del plugin en este servidor.
  const puntos = names.field('loyalty_points');
  const { sql } = db.ops;

  // Hook antes de crear factura
  documents.onBeforeCreate('SalesInvoice', async (ctx: HookContext) => {
    if (ctx.data.total > 10000) {
      throw new Error('Limite excedido');
    }
  });

  // Ruta propia: GET /api/p/<plugin.id>/status, con el permiso de artículos
  routes.register('GET /status', '/items', async (req, res) => {
    const items = await req.tenantClient.select().from(db.schema.items).limit(5);
    res.json({ status: 'active', items: items.length });
  });

  // NUEVO: registrar un widget de dashboard sin tocar manifest.json. `component` apunta al
  // fichero compilado (.js): las fuentes no se empaquetan (ver «Componentes UI»).
  widgets.registerDashboard({
    id: 'mi-plugin-widget',
    title: 'Mi Widget',
    component: 'ui/MyWidget.js',
    size: 'md',
    order: 100,
  });

  // NUEVO: registrar una tool de chat de IA (Keiro) — "skill" del plugin
  aiTools.register('mi_plugin_puntos_fidelidad', (ctx) =>
    tool({
      description: 'Consulta los puntos de fidelidad de un interlocutor.',
      inputSchema: z.object({ partnerId: z.string() }),
      execute: async ({ partnerId }) => {
        // `db.schema` solo conoce las columnas del núcleo: un campo `p_*` se lee con SQL.
        const { rows } = await ctx.tenantClient.execute(
          sql`SELECT ${sql.identifier(puntos)} AS points FROM "BusinessPartner" WHERE id = ${partnerId}`,
        );
        return { points: rows[0]?.points ?? 0 };
      },
    }),
  );
};
```

## Normativa de un pais

La normativa de un pais se publica con JSON en la carpeta `data/` del plugin, sin programar: `pack.json`, `taxes.json`, `accounts.json`, `account-mappings.json`, `payroll-concepts.json`, `document-types.json`, `terminology.json` y `legal-texts.json`. Comprueba el paquete con:

```bash
npx -p @openfactu/plugin-sdk openfactu-validate-pack .
```

`openfactu-validate-pack` es el comando que trae este paquete, no un paquete aparte: asi funciona desde cualquier carpeta. Si el plugin ya tiene `@openfactu/plugin-sdk` en sus dependencias, basta `npx openfactu-validate-pack .`, o un script `"validate": "openfactu-validate-pack ."` en su `package.json` para lanzarlo con `npm run validate`.

Las traducciones van en `i18n/<idioma>.json`, tambien sin programar: los textos del plugin bajo `plugins.<id>` y, en un idioma que Keirost no traiga (`i18n/zh.json`), tambien las claves del nucleo. En pantallas, `useTranslation` de `@openfactu/widget-api`. El mismo comando comprueba que esten bien.

Lo que necesita codigo se registra desde `init()`: `taxes.registerResolver`, `taxIds.registerValidator`, `payroll.registerCalculator`, `reports.register` y `fiscal.registerConnector`. Para construir consultas usa `db.schema` y `db.ops`; no instales `drizzle-orm` en el plugin.

## Tipos disponibles

| Tipo | Descripcion |
|------|-------------|
| `PluginContext` | Lo que recibe `init()`: plugin, routes, names, hooks, documents, factuApi, db, widgets, aiTools... |
| `PluginRouteHandler` | Handler de una ruta propia registrada con `routes.register()` |
| `HookContext` | Lo que recibe un hook: tenantId, db, data, user |
| `PluginInit` | Tipo de la funcion init |
| `PluginManifest` | Estructura del manifest.json |
| `PluginDashboardWidgetInput` | Widget de dashboard registrado por código vía `widgets.registerDashboard()` |
| `PluginDashboardWidget` | Widget de dashboard declarado en `manifest.json` → `ui.dashboardWidgets` |
| `PluginThemePreset` | Preset de tema declarado en `manifest.json` → `ui.themes` |
| `CoreTableName` | Tablas del ERP que se pueden extender |
| `DocumentType` | Tipos de documento (salesInvoice, purchaseInvoice, etc.) |
| `HookEvent` | Eventos de hooks (salesInvoice.beforeCreate, etc.) |
| `HookHandler` | Tipo del handler de un hook |

### `context.routes` — rutas propias

- `routes.register('MÉTODO /ruta', permiso, handler)` — se sirve en `/api/p/<plugin.id>/ruta`. El método es obligatorio (`GET`, `POST`, `PUT`, `PATCH` o `DELETE`) y la ruta admite parámetros de Express (`/items/:id`). El permiso es uno del catálogo de Keirost que un plugin puede tener (`/items`, `/documents`, `/sales/invoices`...) o uno propio (`names.permission('aprobar')`), y se comprueba en cada petición; no hay rutas públicas. Con uno del núcleo, además, la empresa te lo tiene que haber concedido para esa acción. Un token de API (`tk_…`) no entra. Ver [Permisos e identidad](#permisos-e-identidad). Cada empresa llega a las rutas de la versión que tiene activa. Lo que lance el handler se responde con su mensaje y su `statusCode` (500 si no lo trae).

### `context.db` — queries a la base de datos sin necesidad de un hook

- `db.forTenant(tenantId)` — resuelve `tenantId` → schema físico del tenant → cliente Drizzle. Es la **única** vía para acceder a datos de un tenant: siempre pasa por la tabla `Tenant`, nunca acepta un nombre de schema arbitrario (evita fugas entre tenants). Solo da empresas que tienen activa esta versión del plugin.
- En una ruta, un hook o un informe, la empresa de la petición ya llega en su contexto (`req.tenantClient`, `ctx.db`).
- `db.schema` — el módulo de schema tipado del server, para construir queries Drizzle en vez de SQL crudo.

### `context.widgets` — widgets de dashboard programáticos

- `widgets.registerDashboard(widget)` — registra (o actualiza, por `id`) un widget de dashboard desde `init()`, sin necesidad de declararlo en `manifest.json`. Usa el mismo mecanismo ya cableado (Dashboard → `PluginComponentLoader`), así que el `component` apunta a un archivo del propio plugin igual que en `manifest.json`: el `.js` compilado. Un `.tsx` solo funciona en la copia de desarrollo; instalado, daría 404.

### Lo que hay que saber de las versiones

- `init()` tiene 30 segundos. Si no termina, la versión no se carga (como si lanzara), las empresas que la tienen quedan bloqueadas y lo que registre después se ignora. `lifecycle.onActivate` y `onDeactivate` tienen el mismo límite: uno que no termina hace fallar esa activación. Un `init` que vence **no se para**: sigue corriendo por detrás, y cada activación o «Reintentar» de esa versión vuelve a llamar a `init`. No dejes trabajo colgado: lo que esperes fuera de tu código (una API, un fichero, una conexión) lleva tu propio tiempo límite y se suelta si vence.
- Los textos de servidor (`messages` de `i18n/<idioma>.json`) y un idioma nuevo solo cuentan en las empresas que tienen activa esa versión.
- **Un tipo de documento (`documents.register`) usa la configuración de la primera versión que lo registró:** el registro de documentos es común a todas las empresas, así que sus hooks (`hooks` de la configuración), etiquetas y textos de estado son los de esa versión, también en las empresas que tienen otra. Entre versiones solo puede cambiar lo que no forma parte de su forma (tablas, lado, categoría, stock, eventos y ruta deben coincidir, o la segunda versión no carga). Para que el comportamiento cambie con la versión, usa `documents.onBeforeCreate` y los demás hooks de `documents`, que sí van por versión.
- **Varias instancias del servidor** tienen que ver la misma carpeta `plugins/`: una instancia que no encuentra la versión de una empresa la bloquea para todas.
- **Todo lo de las secciones siguientes (tareas, secretos, cobros, aportar al PDF y envíos a la administración) es solo para versiones verificadas.** Una versión aislada (instalada desde GitHub sin verificar) no se activa en ninguna empresa, así que nada de esto le llega. La fase 6 dará `jobs` y `secrets` a las aisladas por `@openfactu/plugin-sdk/sandbox`; el conector fiscal y la aportación al PDF seguirán siendo cosa de las verificadas.

### Tareas periódicas

Declara la tarea en el manifiesto y regístrala en `init`:

```json
{ "jobs": [{ "id": "sync", "every": "15m" }] }
```

```ts
context.jobs.register('sync', async ({ tenantId, jobId, db, secrets, signal, lastRunAt }) => {
  // ...
});
```

El handler recibe `PluginJobContext`: `tenantId`, `jobId` (la tarea que corre), `db` (el cliente de la empresa, sin transacción), `secrets` (los de esta empresa, como `context.secrets.forTenant(tenantId)`), `signal` (se aborta al vencer el tiempo límite) y `lastRunAt` (cuándo corrió la vez anterior en esta empresa, bien o mal, o `null` la primera vez).

- `every` es como mínimo `5m`. `register` con un `id` que el manifiesto no declara, o dos veces el mismo, lanza.
- Corre **una vez por empresa** que tiene activa esta versión: en cuanto se activa y después cada `every`. Nunca se solapan dos vueltas en la misma empresa.
- Una vuelta perdida con el servidor parado se hace **una sola vez** al volver; no se recuperan todas.
- Tiene un tiempo límite (120 s por defecto) y un `signal` que se aborta al vencer: pásalo a tus `fetch`. Un fallo espera a la vuelta siguiente, y tras 3 seguidos se avisa a los administradores.
- **No arranques temporizadores (`setInterval`) en `onActivate` ni en `init`**: no se paran al desactivar ni al cambiar de versión. Para trabajo periódico están las tareas.

### Secretos y certificados

Una clave de API o un certificado no van en el código ni en el zip. Decláralos:

```json
{ "secrets": [{ "id": "apiKey", "kind": "text", "label": "Clave de la API" },
              { "id": "cert", "kind": "certificate", "label": "Certificado de la empresa" }] }
```

El administrador de cada empresa los pone en Aplicaciones, en la ficha del plugin. Se leen cuando se necesitan:

```ts
const secrets = context.secrets.forTenant(tenantId);   // en una tarea o en `submit`, ya viene en `ctx.secrets`
const key = await secrets.text('apiKey');                // string | null
const cert = await secrets.certificate('cert');          // { pfx: Buffer, passphrase: string } | null
```

- Devuelven `null` si no están puestos. Pedir uno no declarado, o con el tipo cambiado, lanza.
- `forTenant` solo vale para empresas con esta versión activa.
- Nunca salen por la API ni viajan en las copias de la empresa: al restaurar una copia hay que ponerlos otra vez. No los guardes en tus tablas ni los escribas en un log.
- Límites: un texto de 1 a 8.192 bytes; un certificado de hasta 64 KB y su contraseña de hasta 1 KB.

### Cobros

```ts
context.payments.onBeforeCreate(({ data }) => { /* data: PaymentHookData */ });
context.payments.onAfterCreate(({ db, data }) => { /* ... */ });
context.payments.onBeforeCancel(({ data }) => { /* ... */ });
context.payments.onAfterCancel(({ db, data }) => { /* ... */ });
```

Saltan para todo cobro o pago de una factura, venga de la API, de una conciliación, de una remesa o de `factuApi`. **Los cuatro corren dentro de la transacción del cobro**: `db` es esa transacción, y lanzar en cualquiera, también en un «después», deshace el cobro entero. A quien cobra le llega como 422 `PAYMENT_HOOK_FAILED` con el nombre de tu plugin y tu texto, o tal cual (con su `statusCode` y su `code`) si los traes. Si lanzas sin `statusCode` (un fallo de tu código, no un rechazo a propósito), quien cobra solo ve que tu plugin lo impidió: el texto del error lo ve entero un SUPERUSER, y nunca con el SQL de una consulta. Al anular, `data.fromOrigin` dice que lo deshace la conciliación o la remesa de la que nació. Aplicar un abono no es un cobro y no los dispara. No hagas llamadas de red aquí: tardar retiene la transacción.

**Tiempo límite.** Cada enganche tiene el de `init` (30 s, `PLUGIN_TIMEOUT_MS` en el servidor). Si no termina, el cobro se deshace (422 `PAYMENT_HOOK_FAILED`, «no ha terminado en N s») y la consulta que tuvieras en marcha se cancela. El `db` que recibiste deja de valer en cuanto tu enganche termina o vence: no lo guardes para usarlo después, porque cualquier consulta con él falla (`PLUGIN_CALL_REVOKED`).

### Aportar al PDF

```ts
context.pdf.registerContributor({
  id: 'qr-fiscal',
  docTypes: ['SINV'],            // sin indicar, todos
  contribute: ({ document, lines, locale }) => ({
    qr: { payload: document.fiscalRef, title: 'Verificable', caption: 'Escanea para comprobar' },
    texts: ['Factura verificable en la sede electrónica'],
  }),
});
```

Las plantillas de fábrica pintan el QR y los textos arriba. Límites: **un solo QR por documento** (el del primer contribuidor que lo dé), de hasta 1.000 caracteres y **2.331 bytes en UTF-8** (un «€» son 3); `title` y `caption`, hasta 200 caracteres; hasta **10 textos por contribuidor y 10 en total por plugin**, de hasta 1.000 caracteres cada uno. **Si `contribute` lanza, no termina a tiempo o se pasa de los límites, el PDF falla** (502, nombrando a tu plugin): no devuelvas algo a medias. Devolver `null` o nada no aporta nada.

### Envíos a la administración

El conector fiscal (`context.fiscal.registerConnector`) va en dos tiempos, para que facturar no dependa de que la administración conteste:

1. **Preparar, sin red.** `onPost` corre dentro de la transacción de asentar. **No llames a la red**: calcula lo que hay que enviar y devuélvelo en `submission` (`{ payload, key? }`). El núcleo lo deja en la cola del conector (`fiscal:<id>`) en la misma transacción, y la factura queda `pending`. Si `onPost` lanza, la factura no se asienta.

   **En fila por conector y empresa.** Antes de llamar a tu `onPost`, el núcleo toma el candado de la cola de tu conector en esa empresa: dos asentados a la vez no entran juntos, el segundo espera a que el primero confirme. Así puedes encadenar la huella sobre el registro anterior: léelo de tu tabla o de la cola con `ctx.db` y estará confirmado, y escribe la nueva con `ctx.db`. Encadena **solo sobre `ctx.db`**: no guardes el «último registro» en memoria, en un fichero ni en otra conexión, porque otra instancia del servidor puede haber asentado entre medias y eso no va en la transacción. Esto vale también para un conector sin `submit`: todo conector con `onPost` (u `onCancel`) va en fila.

   **Tiempo límite.** `onPost` y `onCancel` tienen el de `init` (30 s, `PLUGIN_TIMEOUT_MS`). Si no terminan, el asentado se deshace con 502 `FISCAL_CONNECTOR_TIMEOUT`, que nombra al conector, y la consulta que tuvieras en marcha se cancela. El `db` que recibiste deja de valer en cuanto la llamada termina o vence (`PLUGIN_CALL_REVOKED`). Tras vencer, tu código **sigue corriendo**: lo que hiciera fuera de `ctx.db` (otra conexión, un fichero, una petición) no se deshace con el asentado y ya no va en fila con el siguiente.
2. **Enviar.** `submit(batch, { tenantId, db, secrets, signal })` recibe un lote de la cola, **en orden**, fuera de toda transacción, y devuelve `{ results, waitSeconds? }` con un resultado por `key`:

   | `outcome` | Qué pasa |
   |---|---|
   | `sent` | Aceptado. Se anota `ref` en la factura. |
   | `accepted_with_errors` | Aceptado con advertencias (`code`, `message`). |
   | `rejected` | La administración lo rechaza (`code`, `message`). No se reintenta solo. |
   | `retry` | Sigue pendiente y se vuelve a ofrecer. Lo mismo si falta en `results`. |

   `queue: { batchSize, waitSeconds }` fija el tamaño del lote (1 a 1.000, 1 por defecto) y la espera entre lotes (0 a 86.400 s); `waitSeconds` en el resultado manda sobre el de `queue` si la administración pide esperar. Esa espera se respeta siempre: ni «Reintentar» en una factura ni «Reintentar ahora» en los ajustes del plugin hacen salir otro lote antes de que acabe, también si el lote no terminó ningún envío.

- **Reintentos que no se rinden.** Si `submit` lanza, o un elemento vuelve en `retry`, se reintenta tras 1, 5, 15, 30 y 60 minutos, y después cada 60, sin límite: un envío obligatorio no se abandona.
- **Al menos una vez.** Un lote cortado (el proceso murió, venció el tiempo) puede haber llegado ya a la administración. Se ofrece otra vez con `resend: true` y es cosa del conector no duplicarlo: usa `key` (la clave anti-duplicados, hasta 300 caracteres; sin ella el núcleo pone `<docType>:<documentId>:<event>`) para que la administración reconozca el reenvío, y mira `resend` para pedir «consultar» o enviar como reenvío en vez de crear otro registro.
- **Corregir un rechazo.** Tras un `rejected`, la persona corrige la causa y pulsa «Reintentar» en la factura (o la busca en el listado de facturas filtrado por «Rechazadas», adonde lleva el aviso). El elemento vuelve a ofrecerse, cuando acabe la espera de la administración, con el **mismo `payload`** y con `previous`: `{ outcome, code, message }` del intento anterior. Es el conector quien decide qué hacer con eso, por ejemplo mandar una subsanación en vez de un alta; así se corrige «según la norma». Si el `payload` hay que rehacerlo, hazlo en `submit` a partir de `ctx.db`.
- **Anular una factura emitida es emitir su abono.** El abono es una factura rectificativa y pasa por `onPost` (con `rectifies` con la factura que corrige). `onCancel` llega cuando se cancela un documento ya asentado; una factura emitida no se cancela.
- **Quién envía.** Envía la versión que la empresa tiene activa ahora: al cambiar de versión, la nueva envía lo pendiente si registra un conector con el mismo `id`; con el plugin apagado, la cola espera.
- **Al restaurar una copia**, lo pendiente queda retenido (`held`) hasta que un administrador lo reanude o lo descarte en los ajustes del plugin: la copia puede ser el duplicado de otra empresa y volver a enviar sería un registro doble. «Reintentar» en la factura no lo suelta. Mientras una cola tenga algo retenido **no envía nada nuevo**, para que todo salga en el orden en que se generó; facturar sigue. Al reanudar, lo ya resuelto por la administración se conserva en `previous`. Lo descartado no se envía nunca y la factura queda `discarded`.
- **Un `submit` que no termina** vence a los 120 s y su canal sigue tomado hasta que vuelva. Cada vez que le toque mientras tanto cuenta como otro fallo, y a los 5 se avisa a los administradores: pasa `signal` a tus peticiones para que no se quede colgado.

```ts
context.fiscal.registerConnector({
  id: 'admin',
  name: 'Administración',
  queue: { batchSize: 100, waitSeconds: 5 },
  onPost: ({ document, lines }) => ({
    fiscalStatus: 'pending',
    submission: { key: `${document.id}:alta`, payload: buildRecord(document, lines) },
  }),
  submit: async (batch, { secrets, signal }) => {
    const cert = await secrets.certificate('cert');
    // ...enviar `batch` en orden con `signal`...
    return {
      results: batch.map((item) => ({
        key: item.key,
        outcome: 'sent',
        ref: 'CSV-123',
      })),
    };
  },
});
```

### `context.aiTools` — tools de chat de IA

- `aiTools.register(name, factory)` — registra una tool para el asistente de IA interno (Keiro) sin tocar el core, igual que un hook o un widget. `factory` recibe el contexto por-request (`AiChatToolContext`: `tenantClient`, `tenantId`, `tenantSchema`, `user`, `apiBase`) y debe devolver el resultado de `tool({...})` del paquete `ai` (con `zod` para el `inputSchema`). Si el `name` ya lo usa otra tool (del core o de otro plugin), el registro se ignora — nunca sobreescribe una tool ya presente. Si tu tool crea o modifica algo, pásale `needsApproval: true` a `tool({...})` — el chat mostrará la misma tarjeta de confirmación que usan las acciones del core.

## Permisos e identidad

Un plugin es un usuario más de la empresa: tiene identidad propia y solo puede lo que la empresa le concedió.

- **Su identidad.** Cada paquete tiene una cuenta propia en el servidor (`plugin:<plugin.id>`) que nunca abre sesión ni sale en Usuarios. Cuando el plugin llama a la API recibe un token corto (`kpt_…`, unos minutos) ligado a la empresa, al plugin y a la versión: la empresa es siempre la del token (otra `x-tenant-id` se ignora) y deja de valer en cuanto la empresa desactiva el plugin, cambia de versión o la versión se bloquea o se retira, sin esperar a que caduque y en todas las instancias del servidor (se mira la fila de la empresa en la base en cada petición). Desactivar y volver a activar tampoco revive los tokens de antes: no guardes uno para luego, `context.api` pide uno nuevo en cada llamada. Un token cortado responde 401 `PLUGIN_TOKEN_REVOKED`, uno caducado `PLUGIN_TOKEN_EXPIRED` y uno tocado `PLUGIN_TOKEN_INVALID`. En la auditoría, lo que hace sale con su nombre (`plugin:<id>@<versión>`): también lo que escriben sus rutas, enganches, tareas y envíos.
- **Qué puede.** En segundo plano, lo que pidió en `permissions` y la empresa le concedió al activarlo, más todos sus permisos propios. Cuando actúa por una persona (`ctx.api.forRequest`), la intersección de eso y lo que esa persona tiene en la empresa: ni un ADMIN pasa, a través del plugin, de lo concedido al plugin, y nadie consigue a través del plugin algo que no tiene. Sin `/item-costs` concedido, ninguna respuesta lleva costes.
- **Lo que nunca puede**, aunque lo pida o se lo concedan: instalar o activar plugins, tokens de API, claves de desarrollo, usuarios, roles y permisos, copias de la empresa y ajustes de la plataforma o de seguridad; lo que saca datos saltándose `network` (webhooks, automatizaciones, correo saliente, IA, plantillas PDF, widgets del panel, la web pública y mensajería); los datos de la empresa (`/settings/company`: el logo y la firma los carga el renderizador PDF con red, así que hasta que lo cierre no se pueden pedir; leer la ficha de la empresa, `GET /api/company`, sí); y lo personal de quien mira (avisos, panel y perfil). Su token recibe 403 `PLUGIN_SCOPE_FORBIDDEN` en esas rutas; pedirlas en `permissions` hace que `plugin:pack` y `plugin:install` rechacen el paquete, y una ruta propia no puede gatearse con ellas.
- **El correo saliente**, también fuera de `/api/email`: con `/forms` o `/sales/dunning` concedidos, enviar invitaciones o notas de un formulario (`POST /api/forms/:id/invites`, `/release-scores`) y cartas de impagos (`POST /api/dunning/send/:id`) da 403 `PLUGIN_SCOPE_FORBIDDEN`. Lo demás de esos módulos, sí.
- **Lo de apoyo sigue al módulo.** Las rutas que comparte toda la interfaz no dan datos de un módulo sin su permiso: los adjuntos (`/api/attachments`) piden el del módulo de la entidad (`Item` → `/items`, `SalesInvoice` → `/sales/invoices`…; leer para listar y bajar, escribir para subir, borrar para borrar; uno de un tipo que no es de ningún módulo, 403 `ATTACHMENT_TYPE_UNKNOWN`), `/api/members` alguna pantalla con responsables (CRM, formularios), `/api/document-links` el del tipo de documento y `/api/stock` alguno que haga líneas (artículos, documentos, almacén). Pide en `permissions` el del módulo con el que trabajas.

### Permisos propios

Decláralos en `ownPermissions` del manifiesto. En cada servidor quedan como `/p/<shortId>/<id>`, y solo existen en las empresas que tienen activa una versión que los declara. Por defecto los tiene ADMIN; a los demás se los concede la empresa en Usuarios, agrupados bajo el plugin. Lo concedido se conserva si el plugin se apaga y vuelve a valer al reactivarlo. No se piden en `permissions`: el plugin ya los tiene.

```json
"ownPermissions": [{ "id": "aprobar", "label": "Aprobar etiquetas" }]
```

```ts
export function init({ routes, names }: PluginContext) {
  // '/p/<shortId>/aprobar'; lanza si ownPermissions no declara 'aprobar'.
  const aprobar = names.permission('aprobar');
  routes.register('POST /etiquetas/:id/aprobar', aprobar, async (req, res) => {
    // Solo llega quien tiene /p/<shortId>/aprobar con escritura en esta empresa.
    res.json({ ok: true });
  });
}
```

Una ruta propia con un permiso del núcleo (`routes.register('GET /resumen', '/items', …)`) pide las dos cosas: que la persona lo tenga y que la empresa te lo haya concedido para esa acción (si no, 403 `PLUGIN_PERMISSION_NOT_GRANTED`). Un token de API (`tk_…`) no entra en las rutas de un plugin (403 `PLUGIN_ROUTE_TOKEN_FORBIDDEN`).

### `context.api` — la API de Keirost con tu identidad

La misma `/api` que usa la web, en este servidor, con un token del plugin emitido en cada llamada. Recorre lo mismo que una petición de la web: permisos, costes ocultos, idioma.

- `api.forTenant(tenantId)` — en segundo plano (una tarea, `onActivate`): solo lo concedido al plugin y sus permisos propios.
- `api.forRequest(req)` — por quien llamó a una ruta propia de esta versión, con el `req` tal cual lo recibió el handler: vale la intersección. Con una petición fabricada, de otra versión, de otro plugin o de un token de API lanza `PLUGIN_API_NO_ACTOR`.
- Las dos lanzan `PLUGIN_TENANT_NOT_ACTIVE` si la empresa no tiene activa esta versión, y un cliente guardado lo vuelve a comprobar en cada llamada.
- `get(ruta, query?)`, `post`, `put`, `patch` (`ruta, cuerpo?`) y `delete(ruta)`, con rutas que empiezan por `/api/`. Devuelven `{ status, ok, data }`: un 4xx/5xx no lanza. Lanzan `PLUGIN_API_UNAVAILABLE` con una ruta fuera de `/api/` o si el servidor aún no escucha, y `PLUGIN_API_FAILED` por un fallo de red o al pasar el tiempo límite de los plugins.

```ts
export function init({ routes, api, jobs }: PluginContext) {
  routes.register('GET /rechazadas', '/sales/invoices', async (req, res) => {
    // Por la persona que llama: no ve más facturas de las que ella ve.
    const r = await api.forRequest(req).get('/api/sales/invoices', { fiscal: 'rejected' });
    if (!r.ok) return res.status(r.status).json(r.data);
    res.json(r.data);
  });
  jobs.register('resumen', async ({ tenantId }) => {
    // En segundo plano: lo concedido al plugin.
    const r = await api.forTenant(tenantId).get('/api/items');
    if (!r.ok) throw new Error(`No se pudieron leer los artículos (${r.status})`);
  });
}
```

**No lo uses dentro de la transacción de un enganche** (`documents.on*`, `payments.on*`, `hooks`): la llamada abre otra conexión y podría quedarse esperando a filas que esa transacción tiene bloqueadas. Para eso está el `db` que recibe el enganche. `db.forTenant` y `factuApi` siguen dando acceso completo a la empresa a un plugin verificado; la frontera de los permisos es la API.

En la fase 6, un plugin aislado (`@openfactu/plugin-sdk/sandbox`) recibirá este mismo cliente, con el mismo token y los mismos permisos.

## Componentes UI

Los plugins pueden tener componentes React que se cargan en el ERP. Usa `@openfactu/ui` para los componentes:

```tsx
import React, { useState } from 'react';
import { Card, Button, Table } from '@openfactu/ui';

const Page = () => {
  return (
    <Card>
      <h2>Mi Plugin</h2>
      <Button onClick={() => alert('hola')}>Click</Button>
    </Card>
  );
};

export default Page;
```

En la copia de desarrollo el servidor compila los `.tsx` al vuelo. Una versión instalada no lleva fuentes (`plugin:pack` deja fuera `.ts`, `.tsx` y `.jsx`) y el servidor sirve sus ficheros tal cual, así que cada pantalla y cada widget se compila a un `.js` ESM junto a su fuente, y el manifiesto y `widgets.registerDashboard` apuntan a ese `.js`. React, `react-dom`, `lucide-react`, `@openfactu/ui` y `react-router-dom` se dejan fuera del paquete: los pone el ERP.

```bash
npx esbuild ui/MyWidget.tsx --bundle --format=esm --jsx=transform \
  --external:react --external:react-dom --external:lucide-react \
  --external:@openfactu/ui --external:react-router-dom \
  --outfile=ui/MyWidget.js
```

Con `--jsx=transform` el componente usa `React.createElement`: importa `React` en el fichero (`import React from 'react'`).

## Manifest

Versión 2. Se valida al instalar (`plugin:pack` y `plugin:install` rechazan lo que no cumpla) y una clave desconocida es un error.

```json
{
  "manifestVersion": 2,
  "id": "mi-plugin",
  "version": "1.0.0",
  "engine": ">=1.0.0 <2.0.0",
  "name": "Mi Plugin",
  "description": "Descripcion",
  "logo": "assets/logo.svg",
  "runtime": { "entry": "index.js" },
  "permissions": [{ "path": "/items", "actions": ["read"] }],
  "ui": {
    "routes": [
      {
        "path": "/mi-plugin",
        "title": "Mi Plugin",
        "type": "custom",
        "config": { "component": "ui/Page.js" }
      }
    ],
    "subTabs": [{ "moduleId": "apps", "label": "Mi Plugin", "path": "/mi-plugin" }]
  }
}
```

- `id`: minúsculas, números y guiones. Es el nombre de la carpeta del plugin en desarrollo; el servidor le da una clave propia (`shortId`) que es la de las URL.
- `version`: semver. Cada empresa fija la versión que usa, así que dos empresas pueden tener dos versiones del mismo plugin a la vez.
- `engine`: comparadores separados por espacios (`>=`, `>`, `<=`, `<`, `=` o la versión sola) contra la versión del motor. Una versión incompatible se instala pero no carga.
- `runtime.entry`: el fichero con `init`. Sin él, el plugin es solo de datos.
- `logo` y el `icon` de `ui.modules`, `ui.routes` y `ui.subTabs`: el nombre de un icono de Lucide (`"CreditCard"`, también `"credit-card"`) o una imagen del paquete, `"assets/logo.svg"` (`.svg`, `.png`, `.jpg`, `.webp` o `.gif` dentro de `assets/`). La imagen la sirve el servidor en `/api/plugins/load/<plugin.id>/<versión>/assets/…`; la web pone esa dirección sola, porque el plugin no conoce su `shortId` ni la clave de su versión.
- `ui`: `routes`, `modules`, `subTabs`, `dashboardWidgets` y `themes`. `ui.menuItems` ya no existe: usa `subTabs` o `modules`. Los componentes se escriben en la copia `dev` en `.tsx` y se empaquetan ya compilados (`.js`).
- `migrations`: la carpeta de las migraciones (`"migrations/"`) y `minSchema`, ver [Migraciones](#migraciones).
- `jobs`: tareas periódicas, `[{ "id": "sync", "every": "15m" }]`. Ver [Tareas periódicas](#tareas-periódicas).
- `secrets`: secretos y certificados que la empresa pone en Aplicaciones, `[{ "id": "apiKey", "kind": "text" | "certificate", "label": "Clave de la API" }]`. Ver [Secretos y certificados](#secretos-y-certificados).
- Los `id` de `jobs` y de `secrets`: una letra y luego letras, números, `_` o `-`, hasta 40, sin repetir dentro de su lista. `every` es un número y `m`, `h` o `d` (`15m`, `2h`, `1d`; sin cero delante), y como mínimo `5m`.
- `permissions`: lo que pides de Keirost, `[{ "path": "/items", "actions": ["read"] }]`. Solo rutas del catálogo del núcleo que un plugin puede tener: `plugin:pack` y `plugin:install` rechazan una que no existe, una de las que quedan siempre fuera de tu alcance y cualquier `/p/…` (el SDK ya rechaza esta última). La empresa lo acepta al activar. Ver [Permisos e identidad](#permisos-e-identidad).
- `ownPermissions`: tus permisos propios, `[{ "id": "aprobar", "label": "Aprobar etiquetas", "hint": "Opcional" }]`. `id`: una minúscula y luego minúsculas, números o `-`, hasta 40, sin repetir; como mucho 50. `label` de 1 a 200 caracteres (puede ser una clave de tus traducciones, como `name`: el aviso de instalar la enseña traducida con los `i18n/<idioma>.json` de tu zip) y `hint` hasta 500.
- `network` y `events` se guardan, pero esta versión del servidor todavía no los aplica.

El zip se genera con `plugin:pack` (en la plataforma) y solo lleva el manifiesto, la entrada, `data/`, `i18n/`, `ui/`, `assets/` y `migrations/`.

## Avisos de fuera, avisos a fuera y servicios del motor (0.7.0)

Para integrar un proveedor externo (una pasarela de pago, por ejemplo) sin salir del proceso:

- **Entradas públicas (webhooks).** Declara `"inbound": [{ "id": "stripe" }]` en el manifiesto y
  registra `inbound.register('stripe', async ({ tenantId, rawBody, headers }) => ({ status: 200 }))`.
  El proveedor avisa a `POST /api/hooks/<shortId>/<tenantId>/stripe`, sin sesión: comprueba tú la
  firma con un secreto (`secrets`) sobre `rawBody`. Hasta 1 MB y 60 por minuto; solo llega a
  empresas con tu versión activa.
- **Avisos a una dirección de la empresa.** Con `"outboundWebhooks": true` (se pide como permiso
  al activar), `outbound.enqueue(tenantId, { url, secretId, event, body, key })` lo manda por la
  cola: solo `https` público, firmado con `x-keirost-signature: sha256=<HMAC-SHA256 del cuerpo>`,
  en orden, al menos una vez y con reintentos.
- **Servicios del motor.** `documents.create/post/cancelDraft/findByExternalRef/creditFull`,
  `payments.register`, `partners.find/create/update/upsertContact` y `notify.admins` hacen lo
  mismo que la web (numeración, impuestos, asiento, conectores fiscales), sin HTTP y solo en
  empresas con tu versión activa.
- **Cupones.** `coupons.check(tenantId, code, { itemIds })` dice si un cupón de la empresa vale
  para esos artículos (o el motivo) y `coupons.get(tenantId, id)` lo lee. Una factura creada con
  `documents.create(..., { couponId, lines: [{ ..., discountAmount }] })` lleva el cupón ya
  aplicado por tu pasarela; Keirost lo cuenta como usado al asentarla.

## Migraciones

Las tablas y los campos propios no se crean desde `init()`: se declaran en ficheros de la versión y el servidor los aplica en cada empresa, solo en su esquema y en una transacción, así que si algo falla no queda nada a medias. Al activar o cambiar de versión, la empresa sigue en la que tenía; al arrancar el servidor o al recargar la copia `dev`, queda bloqueada con el motivo hasta que se arregle (ver «Cuándo se aplican»).

```json
{
  "manifestVersion": 2,
  "id": "mi-plugin",
  "version": "1.1.0",
  "migrations": "migrations/",
  "minSchema": 0
}
```

### Ficheros

- `migrations/NNN_nombre.json`: tres cifras desde `001`, sin huecos ni repetidas, y el nombre en minúsculas, números y `_` (`001_notas.json`, `002_color.json`). En la carpeta no puede haber nada más, ni subcarpetas. Lo oculto (`.gitkeep`, `.DS_Store`, `.git/`) se ignora, igual al empaquetar que en la copia `dev`.
- Solo cuentan si el manifiesto declara `migrations`.
- Se validan al empaquetar (`plugin:pack`), al instalar (`plugin:install`) y al cargar la versión, también la copia `dev`: unas que no valen son un fallo de carga, con todos los problemas en el mensaje.
- Cada fichero lleva `{ "operations": [...] }`, con una operación como mínimo.

### Las tres operaciones

`createTable` crea una tabla tuya, `pt_<shortId>_<table>`: al menos una columna, sin nombres repetidos y una clave primaria como mucho. Una columna sin `nullable` no admite vacío.

```json
{
  "operations": [
    {
      "op": "createTable",
      "table": "notas",
      "label": "Notas",
      "columns": [
        { "name": "id", "type": "UUID", "primaryKey": true, "default": "gen_random_uuid()" },
        { "name": "texto", "type": "TEXT", "nullable": true }
      ]
    }
  ]
}
```

`addColumn` añade una columna a una tabla tuya. La columna admite vacío o lleva valor por defecto, y no puede ser clave primaria.

```json
{
  "operations": [
    { "op": "addColumn", "table": "notas", "column": { "name": "nivel", "type": "INTEGER", "default": "0" } }
  ]
}
```

`addField` añade un campo `p_<shortId>_<field>` a una tabla del ERP (`Item`, `BusinessPartner`, `SalesInvoice`…), con su etiqueta, como un campo de usuario. `options` solo con `ENUM` o `MULTISELECT`. No vale para tablas que empiezan por `_` o por `pt_` ni para las internas (`Tenant`, `GlobalUser`, `AuditLog`…). Si la tabla no existe en la empresa, la migración falla al aplicarse.

```json
{
  "operations": [
    {
      "op": "addField",
      "table": "BusinessPartner",
      "field": "loyalty_points",
      "type": "INTEGER",
      "label": "Puntos de fidelidad"
    }
  ]
}
```

- Tipos de columna: `TEXT`, `INTEGER`, `DECIMAL`, `BOOLEAN`, `JSONB`, `UUID` y `TIMESTAMP`.
- Tipos de campo: `TEXT`, `INTEGER`, `DECIMAL`, `BOOLEAN`, `DATE`, `JSONB`, `ENUM`, `MULTISELECT`, `CURRENCY`, `PERCENT`, `URL`, `EMAIL`, `PHONE`, `COLOR`, `REFERENCE` y `FILE`.
- Valores por defecto: números, `true`, `false`, `null`, `now()`, `current_timestamp`, `gen_random_uuid()` o un texto simple entre comillas simples (`'pendiente'`).
- Nombres: letras, números y `_`, sin empezar por un número; con el prefijo, 63 caracteres como mucho.
- Si el nombre ya está ocupado en la empresa (una tabla creada a mano, un campo de usuario con ese nombre), la migración falla: no se adopta lo que no es tuyo.

### `names`: los nombres en este servidor

La `shortId` del plugin (`plugin.id`) la pone el servidor al instalarlo, así que el código no puede escribir `pt_…` a mano. `names.table('notas')` da `pt_<shortId>_notas` y `names.field('loyalty_points')`, `p_<shortId>_loyalty_points`; los dos lanzan si el nombre no vale. El cliente de una empresa ya apunta a su esquema:

```typescript
export const init = ({ names, routes, db }: PluginContext) => {
  const { sql } = db.ops;
  const notas = sql.identifier(names.table('notas'));
  routes.register('GET /notas', '/items', async (req, res) => {
    const { rows } = await req.tenantClient.execute(sql`SELECT id, texto FROM ${notas}`);
    res.json(rows);
  });
};
```

Un tipo de documento propio (`documents.register`) referencia sus tablas, creadas con `createTable`, con `pgTable(names.table('…'), …)` y esos mismos nombres en `headerPgName`/`linePgName`.

### Consultas fuera de `init()`: `rows`, `firstRow` y los atajos de tipos

Para no tener el SQL en las rutas, llévalo a un fichero propio que reciba `sql` y `names` del contexto (no se importan: tienen que ser los del servidor y llevar su `shortId`). `rows(cliente, consulta)` devuelve las filas y `firstRow(cliente, consulta)` la primera o `null`; el cliente es `req.tenantClient`, `await db.forTenant(id)` o el `tx` de una transacción, así que el mismo fichero sirve para rutas, enganches y tareas. `PluginNames`, `PluginSql` y `PluginDb` son los tipos de `names`, `db.ops.sql` y `db`:

```typescript
// src/notasRepo.ts
import { rows, firstRow, type PluginNames, type PluginSql, type PluginDrizzleClient } from '@openfactu/plugin-sdk';

export function notasRepo(sql: PluginSql, names: PluginNames) {
  const notas = sql.identifier(names.table('notas'));
  return {
    listar: (db: PluginDrizzleClient) => rows<{ id: string; texto: string }>(db, sql`SELECT id, texto FROM ${notas}`),
    crear: (db: PluginDrizzleClient, texto: string) =>
      firstRow(db, sql`INSERT INTO ${notas} (texto) VALUES (${texto}) RETURNING *`),
  };
}

// index.ts
export const init = ({ names, routes, db }: PluginContext) => {
  const repo = notasRepo(db.ops.sql, names);
  routes.register('GET /notas', '/items', async (req, res) => res.json(await repo.listar(req.tenantClient)));
};
```

El tipo de las filas (`rows<T>`) es lo que tú dices que son: nadie lo comprueba contra la base. El cliente y `sql` siguen siendo `any` porque este paquete no depende de `drizzle-orm`.

### Solo añaden, y una aplicada no se cambia

- Ninguna operación borra, renombra ni cambia un tipo. Volver a una versión anterior no deshace nada, y desactivar el plugin tampoco toca los datos.
- Lo aplicado queda anotado en la empresa (`_PluginMigration`), con el hash de cada fichero (los finales de línea no cuentan).
- Una migración publicada no se edita: si la empresa ya tiene aplicada la `002` y la versión trae otra `002`, se rechaza (`PLUGIN_MIGRATION_MISMATCH`), también al volver atrás y también en la copia `dev`. Para cambiar algo, añade la `003`.

### `minSchema`: a qué versiones se puede volver

`minSchema` (entero, por defecto `0`, como mucho el número de migraciones y mayor que `0` solo con `migrations`) dice: «con el esquema que dejan mis migraciones funcionan las versiones que llegan al menos a la migración `minSchema`». Se anota con cada migración que aplica esa versión. Volver a una versión con menos migraciones de las que tiene la empresa solo se puede si esa versión llega al mayor `minSchema` anotado (`PLUGIN_SCHEMA_INCOMPATIBLE` si no).

Como las operaciones solo añaden, una versión anterior suele funcionar con el esquema nuevo: de ahí el `0` por defecto. Súbelo cuando añadas algo con lo que una anterior ya no funcione, por ejemplo un campo obligatorio que ella no rellenaría.

### SQL libre

Un fichero `NNN_nombre.sql` se aplica tal cual, con la empresa delante en el `search_path`; `{{schema}}` y `{{shortId}}` se sustituyen por el esquema de la empresa y la `shortId` del plugin. Solo se admite en versiones verificadas: en cualquier otra la activación falla (`PLUGIN_MIGRATION_SQL_NOT_ALLOWED`). Con SQL, todo lo que no sean las tres operaciones corre de tu cuenta.

### Cuándo se aplican

- **Al activar o cambiar de versión** en una empresa, antes de su `onActivate`. Si fallan, la empresa sigue en la que tenía.
- **Al arrancar el servidor**, cada empresa fijada a una versión aplica lo que le falte.
- **Al recargar la copia `dev`** (guardar con el servidor en marcha, `openfactu plugin push` o `watch`), las empresas que la tienen aplican la migración nueva sin desactivar nada. Mientras la migración nueva no se haya aplicado se puede corregir; aplicada, ya no.
- Si al arrancar o al recargar una empresa no se puede poner al día, queda bloqueada con el motivo (en Aplicaciones, con «Reintentar»), sus administradores reciben un aviso y las demás siguen. La respuesta de `push` y de la recarga lo cuenta en `migrationErrors`, con el código de cada empresa; un motivo que puede llevar datos del servidor solo sale entero para un SUPERUSER.

## Publicar una versión

Una versión se publica como una release de GitHub de tu repositorio, y el servidor la instala desde ahí (`openfactu plugin install owner/repo[@tag]`, o «Instalar desde GitHub» en Aplicaciones).

1. **El fichero.** `plugin:pack` deja `plugin-<id>-<versión>.zip` (por ejemplo `plugin-etiquetas-1.3.0.zip`). Sube **uno solo** por release: con ninguno o con varios, la release no se puede instalar.
2. **La tag.** `v<versión>` (o `<versión>`), igual que el `version` del manifiesto. El `id` y la versión del manifiesto tienen que ser los del nombre del fichero.
3. **La atestación.** Un workflow mínimo que empaqueta, atestigua y adjunta el zip:

```yaml
name: release
on:
  push:
    tags: ['v*']
permissions:
  contents: write
  id-token: write
  attestations: write
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      # Si compilas (esbuild, tsc...), hazlo antes: el zip lleva solo lo compilado.
      - name: Empaquetar (sin nada de Keirost)
        run: python3 .github/pack_plugin.py
      - uses: actions/attest-build-provenance@v2
        with:
          subject-path: plugin-*.zip
      - run: gh release create "$GITHUB_REF_NAME" plugin-*.zip --generate-notes
        env:
          GH_TOKEN: ${{ github.token }}
```

Lo que cuenta es que el zip adjunto a la release sea el mismo que atestigua `subject-path`.

`.github/pack_plugin.py` empaqueta el repositorio sin necesitar el CLI ni el código de Keirost, con las mismas reglas que `plugin:pack`: `manifest.json`, la entrada (`runtime.entry`), las pantallas que declara el manifiesto, `data/`, `i18n/`, `ui/`, `assets/` y `migrations/` (o la carpeta que diga `migrations`); sin `.ts`, `.tsx` ni `.jsx` y sin nada oculto.

```python
import json, os, re, zipfile

m = json.load(open("manifest.json", encoding="utf8"))
SRC = re.compile(r"\.(ts|tsx|jsx)$", re.I)
picked = {"manifest.json"}

def add(rel):
    rel = rel.replace("\\", "/")
    if os.path.isfile(rel) and not SRC.search(rel):
        picked.add(rel)

if m.get("runtime", {}).get("entry"):
    add(m["runtime"]["entry"])
for r in m.get("ui", {}).get("routes", []):
    c = (r.get("config") or {}).get("component")
    if isinstance(c, str) and c:
        add(c)
for w in m.get("ui", {}).get("dashboardWidgets", []):
    add(w["component"])
if m.get("logo"):
    add(m["logo"])

folders = {"data", "i18n", "ui", "assets", "migrations"}
if m.get("migrations"):
    folders.add(m["migrations"].rstrip("/"))
for folder in folders:
    for root, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for f in files:
            if not f.startswith("."):
                add(os.path.join(root, f))

out = "plugin-%s-%s.zip" % (m["id"], m["version"])
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for name in sorted(picked):  # orden fijo
        info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))  # fecha fija
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        info.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(info, open(name, "rb").read())
print(out, len(picked), "ficheros")
```

El zip sale igual con el mismo contenido y la misma versión de Python y de zlib del runner. No es idéntico byte a byte al que deja `plugin:pack` (otro compresor), y no hace falta: el servidor fija la versión por el hash del fichero que descarga, y lo que atestigua el workflow es ese mismo fichero. Si cambias de imagen del runner, el hash de una misma versión puede cambiar; vuelve a publicar con otra versión en vez de regenerar la release.

**Qué comprueba el servidor al instalar:** el hash del zip, el manifiesto, que su `engine` admita el servidor, que el `id` y la versión coincidan con el fichero y la tag, y la atestación de procedencia: que el zip salió de ese repositorio y de ese commit. Un repositorio privado queda con la atestación sin comprobar.

**Qué enseña el aviso:** repositorio, tag y commit, la versión, el SHA-256, el estado de la atestación, el nivel (verificada o sin verificar), los permisos que pide y los dominios de red. Quien instala lo acepta de forma explícita.

**Versiones nuevas:** si una versión pide más permisos que la anterior, cada empresa tiene que volver a aceptarlos antes de pasar a ella. Actualizar nunca es automático.

**Niveles:** que una versión sea *verificada* no lo decide ella ni su atestación, sino el catálogo firmado del operador del servidor. Sin esa entrada queda *sin verificar*: se instala, pero aislada (en esta fase no corre en ninguna empresa, salvo que el dueño de un servidor dedicado la dé por suya). El prefijo `openfactu-` en el `id` está reservado a versiones verificadas. El catálogo lo mantiene el operador; el PR para que tu plugin entre en él llega con la plantilla de plugins.

## Desarrollo remoto

Sube tu plugin a un servidor OpenFactu sin necesidad de acceso SSH:

```bash
# Subir una vez
openfactu plugin push --server http://mi-servidor:3000 --client-id ofk_... --client-secret ofs_...

# Auto-sync al guardar
openfactu plugin watch --server http://mi-servidor:3000 --client-id ofk_... --client-secret ofs_...
```

Las dev keys se generan desde la UI del ERP: Plugins > Desarrollo > Generar API Key.

`push` y `watch` solo funcionan con un servidor arrancado con `NODE_ENV=development`: suben la copia de desarrollo (versión `dev`), que solo existe ahí. Con cualquier otro valor, o sin definir, el servidor responde 404 `PLUGIN_DEV_TOOLS_DISABLED` y las claves no sirven. En producción, empaqueta con `plugin:pack` e instala con `plugin:install` desde la consola del servidor.

## Links

- [Documentacion](https://openfactuerp.org/plugins/crear-plugin/)
- [Template](https://github.com/AngelAcedo12/openfactu-plugin-template)
- [Marketplace](https://openfactuerp.org/marketplace/)
- [GitHub](https://github.com/AngelAcedo12/OpenFactu)

## Licencia

MIT
