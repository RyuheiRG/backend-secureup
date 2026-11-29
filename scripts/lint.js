import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// Verificación de sintaxis con el propio Node, sin dependencias nuevas.
// No sustituye a un linter de estilo: solo detecta código que no parsea.
function collectJs(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(directory, entry.name);
    return entry.isDirectory() ? collectJs(fullPath) : [fullPath];
  });
}

const files = [...collectJs('src'), ...collectJs('test')].filter((file) =>
  file.endsWith('.js'),
);

for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

console.log(`lint ok: ${files.length} archivos JavaScript`);
