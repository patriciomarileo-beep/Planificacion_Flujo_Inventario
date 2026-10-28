'use client';

import { FormEvent, useState } from 'react';
import { ArrowRight, Mail } from 'lucide-react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

    setIsSubmitting(false);

    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'No se pudo iniciar sesion.');
      return;
    }

    router.push('/');
    router.refresh();
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-label="Ingreso Plan Flujo Financiero">
        <div className="login-visual">
          <div>
            <p className="eyebrow">FORUS Finanzas</p>
            <h2>Plan Flujo Financiero</h2>
            <p>
              Vista ejecutiva del flujo de inventario para revisar montos, periodos y principales segmentos.
            </p>
          </div>
          <div className="login-chart" aria-hidden="true">
            <span style={{ height: '42%' }} />
            <span style={{ height: '68%' }} />
            <span style={{ height: '54%' }} />
            <span style={{ height: '82%' }} />
            <span style={{ height: '74%' }} />
            <span style={{ height: '92%' }} />
            <span style={{ height: '63%' }} />
          </div>
        </div>

        <form className="login-form" onSubmit={handleSubmit}>
          <p className="eyebrow">Acceso corporativo</p>
          <h1>Ingresa con tu correo FORUS</h1>
          <p>La aplicacion habilita el acceso solo a correos con dominio @forus.cl.</p>

          <div className="field">
            <label htmlFor="email">Correo corporativo</label>
            <input
              id="email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nombre.apellido@forus.cl"
              autoComplete="email"
              required
            />
          </div>

          <button className="primary-button" type="submit" disabled={isSubmitting}>
            <Mail size={16} aria-hidden="true" />
            {isSubmitting ? 'Validando...' : 'Entrar'}
            <ArrowRight size={16} aria-hidden="true" />
          </button>

          {error ? <div className="error-message">{error}</div> : null}
        </form>
      </section>
    </main>
  );
}
