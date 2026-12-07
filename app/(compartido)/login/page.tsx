import { ArrowRight, LogIn } from 'lucide-react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { experimentalReturnPath } from '@/lib/compartido/experimental-return';

const messages: Record<string, string> = {
  configuration: 'No se pudo iniciar el acceso corporativo. Contacta al administrador.',
  google_cancelled: 'El inicio de sesión con Google fue cancelado. Puedes intentarlo nuevamente.',
  invalid_callback: 'La solicitud de acceso venció o no es válida. Inicia sesión nuevamente.',
  invalid_account: 'Usa una cuenta Google corporativa verificada de Forus.',
  google_failed: 'Google no pudo validar la sesión. Intenta nuevamente.',
  access_denied: 'Tu usuario debe estar activo y tener un rol autorizado para acceder. Contacta al administrador.',
  verification_unavailable: 'No se pudo comprobar tu autorización corporativa. Intenta nuevamente.',
  sso_required: 'No se pudo reutilizar automáticamente tu sesión corporativa. Continúa con Google para seleccionar tu cuenta o autorizar el primer acceso.',
};
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const destination=experimentalReturnPath(params.returnTo);
  if (params.signed_out !== '1' && (await getSessionAccess(token)).user) redirect(destination??'/');
  const error = typeof params.error === 'string' ? messages[params.error] : undefined;
  return (
    <main className="login-page">
      <section className="login-card" aria-label="Ingreso Plan Flujo Financiero">
        <div className="login-visual">
          <div>
            <p className="eyebrow">FORUS Finanzas</p>
            <h2>Plan Flujo Financiero</h2>
            <p>Vista ejecutiva del flujo de inventario para revisar montos, períodos y principales segmentos.</p>
          </div>
          <div className="login-chart" aria-hidden="true">
            {[42, 68, 54, 82, 74, 92, 63].map((height, index) => <span key={index} style={{ height: height + '%' }} />)}
          </div>
        </div>
        <form className="login-form" action="/api/auth/google" method="get">
          {destination&&<input type="hidden" name="returnTo" value={destination} />}
          <p className="eyebrow">Acceso corporativo</p>
          <h1>Ingresa con Google de Forus</h1>
          <p>Utiliza tu cuenta corporativa de Google. Validaremos que tu usuario esté activo y tenga acceso habilitado.</p>
          <button className="primary-button" type="submit">
            <LogIn size={18} aria-hidden="true" />
            Continuar con Google
            <ArrowRight size={16} aria-hidden="true" />
          </button>
          <p>Roles habilitados: Administrador, Planificador Financiero y Analista Comercial.</p>
          {error && <div className="error-message" role="alert">{error}</div>}
        </form>
      </section>
    </main>
  );
}
