import { extname } from 'node:path';

export function resolveTypeScriptImport(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && extname(specifier) === '' && !context.parentURL?.includes('/node_modules/')) {
    try { return nextResolve(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return nextResolve(specifier, context);
}
