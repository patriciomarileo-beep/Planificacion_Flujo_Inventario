export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Startup checks must not query BigQuery or depend on a user's session.
export async function GET() {
  return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
}
