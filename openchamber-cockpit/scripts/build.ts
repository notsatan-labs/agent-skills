import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const absWorkingDir = fileURLToPath(root);
const license = readFileSync(new URL('node_modules/@openchamber/sdk/LICENSE', root), 'utf8');
const yamlLicense = readFileSync(new URL('node_modules/yaml/LICENSE', root), 'utf8');

await Promise.all([
    build({
        absWorkingDir,
        entryPoints: ['panel/main.ts'],
        outfile: 'panel/main.js',
        bundle: true,
        platform: 'browser',
        format: 'iife',
        minify: true,
        banner: { js: `/*\n${license.trimEnd().replaceAll('*/', '* /')}\n*/` },
    }),
    build({
        absWorkingDir,
        entryPoints: ['service/main.ts'],
        outfile: 'service/main.js',
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node24',
        banner: {
            // The bundled YAML parser uses CommonJS to load the Node process module.
            js: `/*\n${yamlLicense.trimEnd().replaceAll('*/', '* /')}\n*/\nimport { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);`,
        },
    }),
    build({
        absWorkingDir,
        entryPoints: ['agent/index.ts'],
        outfile: 'agent/index.js',
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node24',
    }),
]);
