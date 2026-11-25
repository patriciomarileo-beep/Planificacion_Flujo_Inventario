import { NextResponse } from 'next/server';


export const runtime = 'nodejs';

export async function POST() {
  return NextResponse.json({ error: 'Inicia sesión con Google en /api/auth/google. El acceso solo con correo fue deshabilitado.' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } });
}
