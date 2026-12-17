import { mkdtemp, cp, readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Preparation only: no processes, credentials, network clients, SQL or writes outside a new temp tree.
const args = Object.fromEntries(process.argv.slice(2).map(value => { const i = value.indexOf('='); return [value.slice(0, i), value.slice(i + 1)]; }));
const root = fileURLToPath(new URL('../../../', import.meta.url)), manifestPath = args['--manifest'], metadataPath = args['--metadata'];
if (!manifestPath || !metadataPath || !manifestPath.startsWith('.cache/')) throw Error('Required: --manifest=.cache/.../manifest.json --metadata=/path/to/captured-table-metadata.json');
const sha = value => createHash('sha256').update(value).digest('hex');
const safe = name => { const result = path.resolve(root, name); if (!result.startsWith(path.resolve(root, '.cache') + path.sep)) throw Error('Capture path outside .cache'); return result; };
const bytes = await readFile(safe(manifestPath)), manifest = JSON.parse(bytes), metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
for (const proof of manifest.sources) {
  const entry = metadata.tables.find(m => m.table === proof.table);
  if (!entry || entry.version !== proof.version || sha(JSON.stringify(entry.fields)) !== proof.schemaHash) throw Error('Captured metadata does not match the source revisions');
}
const destination = await mkdtemp(path.join(tmpdir(), 'hybrid-standalone-cert-'));
for (const name of ['app', 'components', 'lib', 'tests', 'types', 'public', 'deploy', 'config']) await cp(path.join(root, name), path.join(destination, name), { recursive: true });
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (entry.isFile() && /\.(?:json|ts|mjs|js|cjs)$/.test(entry.name) && !entry.name.startsWith('.env')) await cp(path.join(root, entry.name), path.join(destination, entry.name));
}
const proofs = [{ path: manifestPath, sha256: sha(bytes) }, manifest.capture, ...manifest.native, ...(manifest.allOriginalResponses ?? [])];
for (const proof of proofs) {
  const body = await readFile(safe(proof.path)); if (sha(body) !== proof.sha256) throw Error('Capture integrity failed');
  await mkdir(path.dirname(path.join(destination, proof.path)), { recursive: true }); await writeFile(path.join(destination, proof.path), body);
}
await mkdir(path.join(destination, '__cert'), { recursive: true });
await writeFile(path.join(destination, '__cert/metadata.json'), JSON.stringify(metadata));
const origin = args['--origin'] ?? 'http://backend:8080';
await writeFile(path.join(destination, '__cert/config.json'), JSON.stringify({ context: manifest.context, manifestPath, manifestHash: sha(bytes), origin }));
// Copy the deny-only SDK substitute. Production's credential/authentication modules are unchanged.
await cp(path.join(root, 'tests/fixtures/hybrid-certification-sdk.ts.txt'), path.join(destination, '__cert/bigquery.ts'));
let next = await readFile(path.join(root, 'next.config.ts'), 'utf8');
next = "import path from 'node:path';\n" + next.replace('    if (!isServer) {', () => "    if (isServer) config.resolve.alias['@google-cloud/bigquery$'] = path.resolve(process.cwd(), '__cert/bigquery.ts');\n    if (!isServer) {");
await writeFile(path.join(destination, 'next.config.ts'), next);
const api = path.join(destination, 'app/api/hybrid-cert'), page = path.join(destination, 'app/cert');
await mkdir(api, { recursive: true }); await mkdir(page, { recursive: true });
await cp(path.join(root, 'tests/fixtures/hybrid-certification-api.mjs'), path.join(api, 'route.js'));
await cp(path.join(root, 'tests/fixtures/hybrid-certification-page.tsx.txt'), path.join(page, 'page.tsx'));
const provider = path.join(destination, 'components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-provider.tsx');
const text = await readFile(provider, 'utf8'); await writeFile(provider, text.replace('  return <PlanningDataCacheContext.Provider', '  useEffect(()=>{Object.assign(window,{__hybridCertRuntime:value});},[value]);\n  return <PlanningDataCacheContext.Provider'));
// Test runtime images must include only this authorized capture, not another brand's cache.
let docker = await readFile(path.join(root, 'Dockerfile'), 'utf8');
docker = docker.replace('USER 1000:1000', 'COPY --from=builder --chown=1000:1000 /app/.cache ./.cache\nLABEL org.forus.certification-only=true\nUSER 1000:1000');
await writeFile(path.join(destination, 'Dockerfile'), docker);
await writeFile(path.join(destination, '.dockerignore'), 'node_modules\n.next\n.git\n.env*\n');
await writeFile(path.join(destination, 'CERTIFICATION_ONLY.txt'), 'Isolated offline benchmark. Never deploy or publish this build. SDK network methods are denied. No corporate credentials.\n');
console.log(JSON.stringify({ destination, context: manifest.context, manifestHash: sha(bytes), metadataHash: sha(JSON.stringify(metadata)), files: proofs.length, origin, realWritesEnabled: false }));
