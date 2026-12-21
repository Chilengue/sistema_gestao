// scripts/build-server.mjs — bundles the server (TypeScript → dist-server/server.cjs).
// Everything goes into a single file (express, mysql2, zod, bcryptjs included): on the host you only need
// dist/ and dist-server/ (no "npm install" required there, although it also works if you run it).
import { build } from 'esbuild';

export const options = {
    entryPoints: ['server/src/server.ts'],
    outfile: 'dist-server/server.cjs',
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    sourcemap: false,
    minify: false,
    legalComments: 'none',
    logLevel: 'info',
};

if (process.argv[1]?.endsWith('build-server.mjs')) await build(options);
