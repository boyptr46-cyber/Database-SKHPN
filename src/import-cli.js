const path = require('path');
const { importExcelFile } = require('./importer');

const fileArg = process.argv[2];
if (!fileArg) {
  console.error('Usage: node src/import-cli.js <path-to-excel-file> [--replace]');
  process.exit(1);
}

const replaceExisting = process.argv.includes('--replace');
const resolved = path.resolve(fileArg);
console.log(`Importing ${resolved} (replaceExisting=${replaceExisting})...`);
const result = importExcelFile(resolved, { replaceExisting });
console.log('Import selesai:', result);
