export function validateRuntimeConfiguration(env = process.env) {
  const failures = [];
  let origin;
  try {
    const url = new URL(env.APP_URL || '');
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.username || url.password || url.search || url.hash) throw Error();
    origin = url.origin;
  } catch { failures.push('APP_URL debe ser el origen HTTPS del portal.'); }
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID || '') || /^your-/i.test(env.GOOGLE_CLIENT_ID || '')) {
    failures.push('Configura GOOGLE_CLIENT_ID con el cliente OAuth web.');
  }
  if (!env.GOOGLE_CLIENT_SECRET || /^(your-|change-me)/i.test(env.GOOGLE_CLIENT_SECRET)) failures.push('Falta el secreto OAuth de Secret Manager.');
  if (!env.FORUS_SESSION_SECRET || env.FORUS_SESSION_SECRET.length < 32 || /change-me|dev-plan-flujo-financiero-secret/i.test(env.FORUS_SESSION_SECRET)) {
    failures.push('FORUS_SESSION_SECRET debe tener al menos 32 caracteres aleatorios.');
  }
  if (!env.GOOGLE_CLOUD_PROJECT) failures.push('Falta GOOGLE_CLOUD_PROJECT para ejecutar las consultas.');
  if (env.GOOGLE_APPLICATION_CREDENTIALS) failures.push('Cloud Run debe usar su identidad de servicio, sin archivos de claves.');
  if (env.GOOGLE_REDIRECT_URI) {
    try {
      const url = new URL(env.GOOGLE_REDIRECT_URI);
      if (url.origin !== origin || !['/', '/api/auth/google/callback'].includes(url.pathname) || url.search || url.hash || url.username || url.password) throw Error();
    } catch { failures.push('GOOGLE_REDIRECT_URI debe coincidir con APP_URL y el retorno OAuth autorizado.'); }
  }
  const dataAccount = env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT || '';
  if (!/^[a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(dataAccount)) {
    failures.push('Configura BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT para leer las compras vinculadas a Drive.');
  }
  if (env.USE_MOCK_FLUJO_DATA === 'true') failures.push('Cloud Run debe consultar datos reales: USE_MOCK_FLUJO_DATA=false.');
  if (failures.length) throw new Error('Configuracion de Cloud Run incompleta:\n- ' + failures.join('\n- '));
}
