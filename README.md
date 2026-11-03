# @openfactu/plugin-sdk

SDK oficial para desarrollar plugins de [OpenFactu](https://github.com/AngelAcedo12/OpenFactu).

## Instalacion

```bash
npm install @openfactu/plugin-sdk
```

## Inicio rapido

```typescript
import type { PluginContext, HookContext } from '@openfactu/plugin-sdk';
import { tool } from 'ai';
import { z } from 'zod';
import { eq } from 'drizzle-orm';

const PLUGIN_ID = 'mi-plugin';

export const init = async ({ hooks, migration, documents, app, db, widgets, aiTools }: PluginContext) => {
  // Añadir campo a una tabla
  await migration.addCustomField({
    pluginId: PLUGIN_ID,
    tableName: 'BusinessPartner',
    fieldName: 'loyalty_points',
    type: 'INTEGER',
    label: 'Puntos de fidelidad',
  });

  // Hook antes de crear factura
  documents.onBeforeCreate('SalesInvoice', async (ctx: HookContext) => {
    if (ctx.data.total > 10000) {
      throw new Error('Limite excedido');
    }
  });

  // Ruta API personalizada
  app.get(`/api/plugins/${PLUGIN_ID}/status`, (req, res) => {
    res.json({ status: 'active' });
  });

  // NUEVO: consultar la BD directamente, sin necesidad de un hook
  const tenants = await db.public.select().from(db.schema.tenants);
  if (tenants[0]) {
    const tenantDb = await db.forTenant(tenants[0].id);
    const items = await tenantDb.select().from(db.schema.items).limit(5);
    console.log(`Items del tenant ${tenants[0].name}:`, items.length);
  }

  // NUEVO: registrar un widget de dashboard sin tocar manifest.json
  widgets.registerDashboard({
    id: 'mi-plugin-widget',
    title: 'Mi Widget',
    component: 'ui/MyWidget.tsx',
    size: 'md',
    order: 100,
  });

  // NUEVO: registrar una tool de chat de IA (Keiro) — "skill" del plugin
  aiTools.register('mi_plugin_puntos_fidelidad', (ctx) =>
    tool({
      description: 'Consulta los puntos de fidelidad de un interlocutor.',
      inputSchema: z.object({ partnerId: z.string() }),
      execute: async ({ partnerId }) => {
        const [row] = await ctx.tenantClient
          .select()
          .from(db.schema.businessPartners)
          .where(eq(db.schema.businessPartners.id, partnerId));
        return { points: row?.loyalty_points ?? 0 };
      },
    }),
  );
};
```

## Normativa de un pais

La normativa de un pais se publica con JSON en la carpeta `data/` del plugin, sin programar: `pack.json`, `taxes.json`, `accounts.json`, `account-mappings.json`, `payroll-concepts.json`, `document-types.json`, `terminology.json` y `legal-texts.json`. Comprueba el paquete con:

```bash
npx openfactu-validate-pack .
```

Las traducciones van en `i18n/<idioma>.json`, tambien sin programar: los textos del plugin bajo `plugins.<id>` y, en un idioma que Keirost no traiga (`i18n/zh.json`), tambien las claves del nucleo. En pantallas, `useTranslation` de `@openfactu/widget-api`. El mismo comando comprueba que esten bien.

Lo que necesita codigo se registra desde `init()`: `taxes.registerResolver`, `taxIds.registerValidator`, `payroll.registerCalculator`, `reports.register` y `fiscal.registerConnector`. Para construir consultas usa `db.schema` y `db.ops`; no instales `drizzle-orm` en el plugin.

## Tipos disponibles

| Tipo | Descripcion |
|------|-------------|
| `PluginContext` | Lo que recibe `init()`: app, migration, hooks, documents, factuApi, db, widgets, aiTools |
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

### `context.db` — queries a la base de datos sin necesidad de un hook

- `db.public` — cliente Drizzle del schema `public` (Tenant, GlobalUser, PluginField, ...).
- `db.forTenant(tenantId)` — resuelve `tenantId` → schema físico del tenant → cliente Drizzle. Es la **única** vía para acceder a datos de un tenant: siempre pasa por la tabla `Tenant`, nunca acepta un nombre de schema arbitrario (evita fugas entre tenants).
- `db.schema` — el módulo de schema tipado del server, para construir queries Drizzle en vez de SQL crudo.

### `context.widgets` — widgets de dashboard programáticos

- `widgets.registerDashboard(widget)` — registra (o actualiza, por `id`) un widget de dashboard desde `init()`, sin necesidad de declararlo en `manifest.json`. Usa el mismo mecanismo ya cableado (Dashboard → `PluginComponentLoader`), así que el `component` apunta a un archivo del propio plugin igual que en `manifest.json`.

### `context.aiTools` — tools de chat de IA

- `aiTools.register(name, factory)` — registra una tool para el asistente de IA interno (Keiro) sin tocar el core, igual que un hook o un widget. `factory` recibe el contexto por-request (`AiChatToolContext`: `tenantClient`, `tenantId`, `tenantSchema`, `user`, `apiBase`) y debe devolver el resultado de `tool({...})` del paquete `ai` (con `zod` para el `inputSchema`). Si el `name` ya lo usa otra tool (del core o de otro plugin), el registro se ignora — nunca sobreescribe una tool ya presente. Si tu tool crea o modifica algo, pásale `needsApproval: true` a `tool({...})` — el chat mostrará la misma tarjeta de confirmación que usan las acciones del core.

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

## Manifest

```json
{
  "name": "Mi Plugin",
  "version": "1.0.0",
  "description": "Descripcion",
  "logo": "Puzzle",
  "ui": {
    "routes": [
      {
        "path": "/plugin/mi-plugin",
        "title": "Mi Plugin",
        "type": "custom",
        "config": { "component": "ui/Page.tsx" }
      }
    ],
    "menuItems": [
      { "label": "Mi Plugin", "path": "/plugin/mi-plugin", "icon": "Puzzle" }
    ]
  }
}
```

## Desarrollo remoto

Sube tu plugin a un servidor OpenFactu sin necesidad de acceso SSH:

```bash
# Subir una vez
openfactu plugin push --server http://mi-servidor:3000 --client-id ofk_... --client-secret ofs_...

# Auto-sync al guardar
openfactu plugin watch --server http://mi-servidor:3000 --client-id ofk_... --client-secret ofs_...
```

Las dev keys se generan desde la UI del ERP: Plugins > Desarrollo > Generar API Key.

## Links

- [Documentacion](https://openfactuerp.org/plugins/crear-plugin/)
- [Template](https://github.com/AngelAcedo12/openfactu-plugin-template)
- [Marketplace](https://openfactuerp.org/marketplace/)
- [GitHub](https://github.com/AngelAcedo12/OpenFactu)

## Licencia

MIT
