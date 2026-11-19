import { validateRuntimeConfiguration } from './runtime-config.mjs';

try { validateRuntimeConfiguration(); }
catch (error) { console.error(error.message); process.exit(1); }

// Next's standalone server receives PORT and handles process shutdown directly.
await import('../server.js');
