'use client';

import { useRef, useState } from 'react';
import { Download, FileSliders, LoaderCircle } from 'lucide-react';
import { usePlanningDisplay } from '../compartido/planning-display';
import { buildReportingPresentation } from './reporting-presentation-model';
import type { ReportingPresentationInput } from './reporting-presentation-model';
import styles from '../compartido/flujo-inventario.module.css';

type Props = Omit<ReportingPresentationInput, 'collection' | 'fullYear' | 'moneyDecimals' | 'generatedAt'> & { loading?: boolean };

async function readForusLogo(): Promise<string | undefined> {
  try {
    const response = await fetch('/compartido/images/forus-logo.jpg', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return undefined;
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('No se pudo cargar el logo.'));
      reader.readAsDataURL(blob);
    });
  } catch { return undefined; }
}

export function ReportingPresentationDownload({ loading = false, ...input }: Props) {
  const { moneyDecimals } = usePlanningDisplay();
  const busy = useRef(false);
  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; message: string } | null>(null);
  async function download(event: React.MouseEvent<HTMLButtonElement>) {
    if (busy.current || loading) return;
    busy.current = true; setGenerating(true); setStatus(null);
    try {
      // Capture the visible collection controls before importing the generator. No data is fetched again.
      const dashboard = event.currentTarget.closest('[data-reporting-dashboard]');
      const collection = dashboard?.querySelector<HTMLSelectElement>('[data-reporting-collection]')?.value ?? '';
      const fullYear = dashboard?.querySelector<HTMLSelectElement>('[data-reporting-purchase-period]')?.value === 'year';
      const snapshot = buildReportingPresentation({ ...input, collection, fullYear, moneyDecimals });
      const [{ createReportingPresentation }, logo] = await Promise.all([import('./reporting-presentation'), readForusLogo()]);
      const presentation = createReportingPresentation(snapshot, logo);
      await presentation.writeFile({ fileName: snapshot.fileName, compression: true });
      setStatus({ error: false, message: 'Presentación generada. Revisa tus descargas.' });
    } catch {
      setStatus({ error: true, message: 'No se pudo generar la presentación. Intenta descargarla nuevamente.' });
    } finally { busy.current = false; setGenerating(false); }
  }
  const classLabel = input.className.startsWith('__') ? 'Todas las clases' : input.className;
  return <div className={styles.reportingExport}>
    <div className={styles.reportingExportDescription}><FileSliders size={21} aria-hidden="true" />
      <div><strong>Presentación financiera</strong><span>{input.brand} · {classLabel} · {input.year}</span></div>
    </div>
    <button type="button" className={styles.reportingExportButton} disabled={loading || generating} aria-busy={generating} onClick={download}>
      {generating ? <LoaderCircle className={styles.reportingExportSpinner} size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
      {generating ? 'Generando presentación…' : loading ? 'Cargando datos…' : 'Descargar presentación'}<small>PowerPoint</small>
    </button>
    {status && <p className={status.error ? styles.reportingExportError : styles.reportingExportStatus} role={status.error ? 'alert' : 'status'}>{status.message}</p>}
  </div>;
}
