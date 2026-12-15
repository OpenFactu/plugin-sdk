import type { PluginSecretsAccessor } from './index';

/**
 * Normativa de un país o zona. Un paquete se publica sin programar, con JSON en
 * la carpeta `data/` del plugin (`pack.json` y los ficheros de `PACK_SECTION_FILES`).
 * Lo que necesita código se registra desde `init()`: resolver de impuestos,
 * validador de identificación fiscal, cálculo de nómina, informes y conector fiscal.
 *
 * Este fichero no depende de React ni de nada del servidor, para poder usarlo
 * desde scripts de validación (`@openfactu/plugin-sdk/localization`).
 */
import fs from 'fs';
import path from 'path';

export interface LocalizationTerminology {
  /** Nombre del impuesto en la factura: "IVA", "GST"... */
  tax?: string;
  /** Identificación fiscal: "NIF", "VAT number"... */
  taxId?: string;
  withholding?: string;
  /** Retención sobre la renta en la nómina. */
  incomeTax?: string;
  socialEmployee?: string;
  socialEmployer?: string;
}

export type PayrollConceptCategory = 'income_tax' | 'social_employee' | 'social_employer';

export interface LocalizationPack {
  id: string;
  name: string;
  version: string;
  /** Países ISO 3166-1 alpha-2. */
  countries: string[];
  /** Cómo reconocer empresas que ya usaban esta normativa, además de por su país. */
  adoption?: { taxCodePrefixes?: string[] };
  /** Términos por idioma: `{ es: {...}, en: {...} }`. */
  terminology?: Record<string, LocalizationTerminology>;
  taxes?: Array<{
    code: string;
    /** Porcentaje, p. ej. 21 para el 21 %. */
    rate: number;
    category?: string;
    validFrom?: string;
    validTo?: string;
  }>;
  accounts?: Array<{
    code: string;
    name: string;
    type: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  }>;
  /**
   * Cuenta de cada concepto contable. Kinds genéricos: sales_revenue, tax_output,
   * customer_receivable, withholding_receivable, purchase_expense, tax_input,
   * supplier_payable, withholding_payable, cash, bank, payroll_gross,
   * payroll_income_tax, payroll_social_employee, payroll_social_employer,
   * payroll_net, retained_earnings, result. Un impuesto puede pedir el suyo con
   * `accountKind`.
   */
  accountMappings?: Array<{ kind: string; code: string }>;
  payrollConcepts?: Array<{
    code: string;
    name: string;
    kind: 'devengo' | 'deduccion' | 'aportacion_empresa';
    calculation?: 'fixed' | 'percent_of_base' | 'per_hour';
    defaultPercent?: number;
    category?: PayrollConceptCategory;
    taxableIncomeTax?: boolean;
    taxableSocial?: boolean;
  }>;
  documentTypes?: Array<{
    code: string;
    name: string;
    docCategory: 'invoice' | 'credit_note' | 'debit_note' | 'ticket';
    isRectify?: boolean;
    sortOrder?: number;
  }>;
  legalTexts?: Array<{ docTypes?: string[]; locale?: string; text: string }>;
}

/** Ficheros opcionales de `data/`, además del `pack.json` obligatorio. */
export const PACK_SECTION_FILES: Record<string, string> = {
  taxes: 'taxes.json',
  accounts: 'accounts.json',
  accountMappings: 'account-mappings.json',
  payrollConcepts: 'payroll-concepts.json',
  documentTypes: 'document-types.json',
  terminology: 'terminology.json',
  legalTexts: 'legal-texts.json',
};

/** Lee un paquete de su carpeta `data/`. Null si no tiene `pack.json`. */
export function readPackDirectory(dataDir: string): LocalizationPack | null {
  const packFile = path.join(dataDir, 'pack.json');
  if (!fs.existsSync(packFile)) return null;
  const pack = JSON.parse(fs.readFileSync(packFile, 'utf8'));
  for (const [section, file] of Object.entries(PACK_SECTION_FILES)) {
    const full = path.join(dataDir, file);
    if (fs.existsSync(full)) pack[section] = JSON.parse(fs.readFileSync(full, 'utf8'));
  }
  return pack;
}

const isText = (v: unknown) => typeof v === 'string' && v.length > 0;
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];
const CONCEPT_KINDS = ['devengo', 'deduccion', 'aportacion_empresa'];
const CALCULATIONS = ['fixed', 'percent_of_base', 'per_hour'];
const CATEGORIES = ['income_tax', 'social_employee', 'social_employer'];
const DOC_CATEGORIES = ['invoice', 'credit_note', 'debit_note', 'ticket'];

function repeated(values: string[]): string[] {
  return [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];
}

/**
 * Comprueba un paquete con los mismos criterios que el servidor al cargarlo.
 * Devuelve los errores en lenguaje llano; una lista vacía es que está bien.
 */
export function validateLocalizationPack(pack: any): string[] {
  const errors: string[] = [];
  if (!pack || typeof pack !== 'object') return ['El paquete no es un objeto'];

  if (!/^[a-z0-9][a-z0-9_-]*$/.test(pack.id ?? '')) {
    errors.push('pack.json: "id" solo admite minúsculas, números, - y _');
  }
  if (!isText(pack.name)) errors.push('pack.json: falta "name"');
  if (!isText(pack.version)) errors.push('pack.json: falta "version"');
  if (!Array.isArray(pack.countries) || pack.countries.some((c: any) => !/^[A-Z]{2}$/.test(c))) {
    errors.push('pack.json: "countries" debe ser una lista de códigos ISO de 2 letras');
  }

  (pack.taxes ?? []).forEach((t: any, i: number) => {
    const where = `taxes.json[${i}]`;
    if (!isText(t.code)) errors.push(`${where}: falta "code"`);
    if (typeof t.rate !== 'number' || t.rate < 0 || t.rate > 999.99) {
      errors.push(`${where}: "rate" debe ser un porcentaje entre 0 y 999.99`);
    }
    if (t.validFrom && !isDate(t.validFrom)) errors.push(`${where}: "validFrom" debe ser AAAA-MM-DD`);
    if (t.validTo && !isDate(t.validTo)) errors.push(`${where}: "validTo" debe ser AAAA-MM-DD`);
  });
  for (const code of repeated((pack.taxes ?? []).map((t: any) => t.code))) {
    errors.push(`taxes.json: el código ${code} está repetido`);
  }

  (pack.accounts ?? []).forEach((a: any, i: number) => {
    const where = `accounts.json[${i}]`;
    if (!isText(a.code)) errors.push(`${where}: falta "code"`);
    if (!isText(a.name)) errors.push(`${where}: falta "name"`);
    if (!ACCOUNT_TYPES.includes(a.type)) {
      errors.push(`${where}: "type" debe ser uno de ${ACCOUNT_TYPES.join(', ')}`);
    }
  });
  for (const code of repeated((pack.accounts ?? []).map((a: any) => a.code))) {
    errors.push(`accounts.json: el código ${code} está repetido`);
  }

  const accountCodes = new Set((pack.accounts ?? []).map((a: any) => a.code));
  (pack.accountMappings ?? []).forEach((m: any, i: number) => {
    const where = `account-mappings.json[${i}]`;
    if (!isText(m.kind)) errors.push(`${where}: falta "kind"`);
    if (!accountCodes.has(m.code)) {
      errors.push(`${where}: "${m.kind}" apunta a la cuenta ${m.code}, que no está en accounts.json`);
    }
  });

  (pack.payrollConcepts ?? []).forEach((c: any, i: number) => {
    const where = `payroll-concepts.json[${i}]`;
    if (!isText(c.code)) errors.push(`${where}: falta "code"`);
    if (!isText(c.name)) errors.push(`${where}: falta "name"`);
    if (!CONCEPT_KINDS.includes(c.kind)) {
      errors.push(`${where}: "kind" debe ser uno de ${CONCEPT_KINDS.join(', ')}`);
    }
    if (c.calculation && !CALCULATIONS.includes(c.calculation)) {
      errors.push(`${where}: "calculation" debe ser uno de ${CALCULATIONS.join(', ')}`);
    }
    if (c.category && !CATEGORIES.includes(c.category)) {
      errors.push(`${where}: "category" debe ser uno de ${CATEGORIES.join(', ')}`);
    }
  });

  (pack.documentTypes ?? []).forEach((t: any, i: number) => {
    const where = `document-types.json[${i}]`;
    if (!isText(t.code)) errors.push(`${where}: falta "code"`);
    if (!isText(t.name)) errors.push(`${where}: falta "name"`);
    if (!DOC_CATEGORIES.includes(t.docCategory)) {
      errors.push(`${where}: "docCategory" debe ser uno de ${DOC_CATEGORIES.join(', ')}`);
    }
  });

  (pack.legalTexts ?? []).forEach((t: any, i: number) => {
    if (!isText(t.text)) errors.push(`legal-texts.json[${i}]: falta "text"`);
  });

  return errors;
}

const CORE_LOCALES = ['es', 'en'];
const LOCALE_FILE = /^([a-z]{2,3}(?:-[A-Z]{2})?)\.json$/;
const RESERVED_KEYS = ['messages', 'pdf'];

function flattenTexts(node: any, prefix: string, out: Map<string, string>, errors: string[]): void {
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    errors.push(`${prefix || 'raíz'}: tiene que ser un objeto de textos`);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    const path_ = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path_, value);
    else flattenTexts(value, path_, out, errors);
  }
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

export interface TranslationReport {
  languages: string[];
  errors: string[];
  warnings: string[];
}

/**
 * Comprueba `i18n/*.json` de un plugin: que los ficheros se lean, que todo sean
 * textos, que en español e inglés solo se añadan claves propias y que las
 * traducciones no se hayan dejado claves ni variables `{nombre}`.
 */
export function validatePluginTranslations(i18nDir: string): TranslationReport {
  const report: TranslationReport = { languages: [], errors: [], warnings: [] };
  if (!fs.existsSync(i18nDir)) return report;

  const catalogs = new Map<string, Map<string, string>>();
  for (const file of fs.readdirSync(i18nDir)) {
    if (!file.endsWith('.json')) continue;
    const match = LOCALE_FILE.exec(file);
    if (!match) {
      report.errors.push(`i18n/${file}: el nombre tiene que ser un idioma, como zh.json o pt-BR.json`);
      continue;
    }
    const locale = match[1];
    let content: any;
    try {
      content = JSON.parse(fs.readFileSync(path.join(i18nDir, file), 'utf8'));
    } catch (err: any) {
      report.errors.push(`i18n/${file}: JSON no válido: ${err.message}`);
      continue;
    }
    const errors: string[] = [];
    const texts = new Map<string, string>();
    flattenTexts(content, '', texts, errors);
    for (const error of errors) report.errors.push(`i18n/${file}: ${error}`);
    if (CORE_LOCALES.includes(locale)) {
      for (const key of Object.keys(content ?? {})) {
        if (key === 'plugins' || RESERVED_KEYS.includes(key)) continue;
        report.errors.push(
          `i18n/${file}: "${key}" no vale: en ${locale} solo se añaden claves bajo "plugins.<tu-plugin>"; las del núcleo no se pueden cambiar`,
        );
      }
    }
    catalogs.set(locale, texts);
    report.languages.push(locale);
  }

  // Lo que se compara es lo propio del plugin: un idioma nuevo puede traer además
  // las claves del núcleo, que los demás idiomas del plugin no tienen por qué repetir.
  const own = (key: string) => key.startsWith('plugins.') || key.startsWith('messages.');
  const allKeys = new Set<string>();
  for (const texts of catalogs.values()) {
    for (const key of texts.keys()) if (own(key)) allKeys.add(key);
  }
  for (const [locale, texts] of catalogs) {
    for (const key of allKeys) {
      if (!texts.has(key)) {
        report.warnings.push(`i18n/${locale}.json: falta "${key}"`);
      }
    }
  }
  for (const key of allKeys) {
    const versions = [...catalogs].filter(([, texts]) => texts.has(key));
    if (versions.length < 2) continue;
    const [firstLocale, firstTexts] = versions[0];
    const expected = placeholders(firstTexts.get(key)!).join(',');
    for (const [locale, texts] of versions.slice(1)) {
      if (placeholders(texts.get(key)!).join(',') !== expected) {
        report.errors.push(
          `"${key}": las variables {…} de ${locale} no coinciden con las de ${firstLocale}`,
        );
      }
    }
  }
  return report;
}

/** Un impuesto de una línea de documento. Ver `PluginContext.taxes`. */
export interface TaxComponent {
  code: string;
  category?: string;
  label?: string;
  /** Porcentaje. Con `base` o `amount` explícitos, solo informativo. */
  rate: number;
  /** Base imponible. Por defecto, el neto de la línea. */
  base?: number;
  /** Cuota. Por defecto, `base * rate / 100`. */
  amount?: number;
  /** Se resta del total en vez de sumarse. */
  isWithholding?: boolean;
  /** Mapeo contable de la cuota. Por defecto, tax_output / tax_input según el lado. */
  accountKind?: string;
  packId?: string;
  packVersion?: string;
}

export interface TaxResolverContext {
  tenantId: string;
  db: any;
  side: 'sales' | 'purchase';
  docTable: string;
  date: Date | string;
  /** Interlocutor del documento, con su país. */
  partner: any;
  item: any;
  line: any;
  lineIndex: number;
  /** Grupo de impuesto elegido en la línea, si existe. */
  taxGroup: any | null;
  request: any;
}

/** Devuelve los impuestos de la línea, o null para dejar el cálculo estándar. */
export type TaxResolver = (
  ctx: TaxResolverContext,
) => TaxComponent[] | null | undefined | Promise<TaxComponent[] | null | undefined>;

/** Mensaje si el valor no es válido; null si lo es. */
export type TaxIdValidator = (value: string) => string | null | undefined;

export interface PayrollCalculation {
  lineUpdates: Array<{ id: string; baseAmount: string; amount: string; rate: string }>;
  totals: {
    gross: number;
    incomeTax: number;
    socialEmployee: number;
    socialEmployer: number;
    otherDeductions: number;
    netPay: number;
  };
}

/** Devuelve el cálculo definitivo, o null para dejar el estándar. */
export type PayrollCalculator = (input: {
  tenantId: string;
  payrollId: string;
  lines: any[];
  concepts: any[];
  standard: PayrollCalculation;
}) => PayrollCalculation | null | undefined | Promise<PayrollCalculation | null | undefined>;

export interface PluginReportResult {
  title?: string;
  subtitle?: string;
  orientation?: 'portrait' | 'landscape';
  sections: Array<{
    title?: string;
    columns: ReadonlyArray<{
      readonly key: string;
      readonly label: string;
      readonly format?: 'date' | 'money' | 'percent' | 'integer' | 'text';
      readonly align?: 'left' | 'right' | 'center';
      readonly width?: string;
    }>;
    rows: Array<Record<string, any>>;
    totals?: { label: string; values: Record<string, number> };
  }>;
}

export interface PluginReportDefinition {
  id: string;
  title: string;
  description?: string;
  run: (ctx: {
    tenantId: string;
    db: any;
    /** Filtros de la petición: `from` y `to` ya como Date. */
    filters: { from?: Date; to?: Date; [key: string]: any };
    locale: string;
    /** Traduce una clave al idioma de la petición. Hace falta para el texto de las filas. */
    t: (key: string, vars?: Record<string, string | number>) => string;
  }) => Promise<PluginReportResult> | PluginReportResult;
}

/**
 * Lo que dice la factura de su envío a la administración (`fiscalStatus` de la cabecera).
 * `discarded`: retenido al restaurar una copia y descartado por un administrador.
 */
export type FiscalStatus = 'pending' | 'sent' | 'accepted_with_errors' | 'rejected' | 'discarded';

export interface FiscalResult {
  fiscalHash?: string | null;
  fiscalHashPrev?: string | null;
  fiscalStatus?: string | null;
  fiscalRef?: string | null;
  fiscalSentAt?: Date | null;
  /**
   * Lo que hay que enviar a la administración, preparado sin red dentro de la transacción: el
   * núcleo lo pone en la cola y `submit` lo envía después. `key` evita duplicados (ver el README).
   */
  submission?: { payload: unknown; key?: string };
}

export interface FiscalContext {
  tenantId: string;
  /** Transacción abierta: si el conector lanza, el documento no se asienta. */
  db: any;
  user: any;
  docType: string;
  side: 'sales' | 'purchase';
  document: any;
  lines: any[];
  /** En un abono, la factura que corrige: su número, fecha y campos fiscales. */
  rectifies?: any;
}

/** Un envío de la cola, tal como lo recibe `submit`. */
export interface FiscalSubmission {
  id: string;
  /** La clave anti-duplicados: la de `submission.key` o, sin ella, la que pone el núcleo. */
  key: string;
  event: 'post' | 'cancel';
  docType: string;
  documentId: string;
  /** Lo que devolvió `onPost`/`onCancel` en `submission.payload`. */
  payload: unknown;
  /** Número de intento, desde 1. */
  attempt: number;
  /** Ya se intentó antes: puede haber llegado a la administración. Envíalo como reenvío. */
  resend: boolean;
  /** El último resultado de la administración (un rechazo que se reintenta), o null. */
  previous: { outcome: string | null; code: string | null; message: string | null } | null;
  createdAt: Date;
}

export interface FiscalSubmitContext {
  tenantId: string;
  /** El cliente de la empresa, sin transacción. */
  db: any;
  /** Los secretos y certificados que declara la versión, de esta empresa. */
  secrets: PluginSecretsAccessor;
  /** Se aborta al vencer el tiempo límite: lo que devuelvas después se descarta. */
  signal: AbortSignal;
}

export interface FiscalItemResult {
  /** La `key` del envío al que contesta. */
  key: string;
  /** `retry` (o no venir en la respuesta): sigue pendiente y se vuelve a ofrecer. */
  outcome: 'sent' | 'accepted_with_errors' | 'rejected' | 'retry';
  ref?: string;
  code?: string;
  message?: string;
}

export interface FiscalSubmitResult {
  results: FiscalItemResult[];
  /** Lo que pide la administración esperar antes del siguiente lote; si no, `queue.waitSeconds`. */
  waitSeconds?: number;
}

export interface FiscalConnector {
  /** Letra y luego letras, números, `_` o `-`, hasta 40: es el nombre de su cola (`fiscal:<id>`). */
  id: string;
  name: string;
  /**
   * Al asentar, dentro de la transacción: sin red. Lo que devuelva se guarda en la factura y, si
   * trae `submission`, va a la cola. Lanzar impide asentar.
   */
  onPost?: (ctx: FiscalContext) => Promise<FiscalResult | void> | FiscalResult | void;
  /**
   * Al cancelar un documento ya asentado. Una factura emitida no se cancela: se corrige
   * con su abono, que pasa por `onPost` con `rectifies`.
   */
  onCancel?: (ctx: FiscalContext) => Promise<FiscalResult | void> | FiscalResult | void;
  /**
   * Envía un lote de la cola, en orden, fuera de toda transacción. Devuelve un resultado por
   * `key`; lo que falte cuenta como `retry`. Si lanza, todo el lote se reintenta. Sin él, el
   * conector no puede devolver `submission`.
   */
  submit?: (batch: FiscalSubmission[], ctx: FiscalSubmitContext) => Promise<FiscalSubmitResult>;
  /** Lote (1 a 1.000, 1 por defecto) y espera entre lotes (0 a 86.400 s, 0 por defecto). */
  queue?: { batchSize?: number; waitSeconds?: number };
}

export interface PluginLifecycleContext {
  tenantId: string;
  db: any;
}
