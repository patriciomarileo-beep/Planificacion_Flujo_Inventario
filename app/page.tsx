import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { DashboardShell } from '@/components/dashboard-shell';
import { readSessionEmail, SESSION_COOKIE_NAME } from '@/lib/auth';

export default async function HomePage() {
  const cookieStore = await cookies();
  const email = readSessionEmail(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  if (!email) {
    redirect('/login');
  }

  return <DashboardShell email={email} />;
}
