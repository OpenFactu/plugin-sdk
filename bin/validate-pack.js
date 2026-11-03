#!/usr/bin/env node
// Comprueba un plugin antes de publicarlo: su paquete de normativa (data/) y sus
// traducciones (i18n/). Uso: openfactu-validate-pack [carpeta]
const path = require('path');
const {
  readPackDirectory,
  validateLocalizationPack,
  validatePluginTranslations,
} = require('../dist/localization');

const pluginDir = path.resolve(process.argv[2] || '.');
const errors = [];

let pack = null;
try {
  pack = readPackDirectory(path.join(pluginDir, 'data'));
} catch (err) {
  errors.push(`data/: JSON no válido: ${err.message}`);
}
if (pack) errors.push(...validateLocalizationPack(pack));

const translations = validatePluginTranslations(path.join(pluginDir, 'i18n'));
errors.push(...translations.errors);

for (const warning of translations.warnings) console.warn(`  aviso: ${warning}`);

if (errors.length > 0) {
  console.error(`El plugin tiene ${errors.length} error(es):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

if (pack) console.log(`Paquete "${pack.id}" ${pack.version}: correcto.`);
if (translations.languages.length > 0) {
  console.log(`Traducciones: ${translations.languages.sort().join(', ')}.`);
}
if (!pack && translations.languages.length === 0) {
  console.log('No hay data/pack.json ni i18n/: nada que comprobar.');
}
