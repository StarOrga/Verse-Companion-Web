#!/usr/bin/env node
// Writes docs/api/openapi.json from SPEC in supabase/functions/api/openapi.ts (npm run export:openapi).
// Node strips the types itself; the file's only import is type-only.
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SPEC } from '../supabase/functions/api/openapi.ts';

export const TARGET = fileURLToPath(new URL('../docs/api/openapi.json', import.meta.url));
export const render = () => `${JSON.stringify(SPEC, null, 2)}\n`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(TARGET, render());
