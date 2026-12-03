import { redirect } from 'next/navigation';
import { ROLE_HOME_ROUTE } from '@worksphere/shared';
import { getServerSession } from '@/lib/auth-guard';

export default async function HomePage() {
  const user = await getServerSession();
  if (!user) {
    redirect('/login');
  }
  redirect(ROLE_HOME_ROUTE[user.role]);
}
