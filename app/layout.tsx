import type { Metadata } from 'next';

import './(compartido)/globals.css';

export const metadata: Metadata = {
  title: 'Plan Flujo Financiero',
  description: 'Resumen ejecutivo de flujo financiero de inventario FORUS',
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="es-CL">
      <body>{children}</body>
    </html>
  );
}
