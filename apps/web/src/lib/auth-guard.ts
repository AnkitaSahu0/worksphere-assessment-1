import { redirect } from 'next/navigation';
import type { AuthUser, UserRole } from '@worksphere/shared';
import { ServerApiError, serverFetch } from './server-api';

export async function getServerSession(): Promise<AuthUser | null> {
  try {
    const data = await serverFetch<{ user: AuthUser }>('/auth/me');
    return data.user;
  } catch (err) {
    if (err instanceof ServerApiError && (err.status === 401 || err.status === 403)) {
      return null;
    }
    return null;
  }
}

export async function requireServerRole(allowedRoles: UserRole[]): Promise<AuthUser> {
  const user = await getServerSession();
  if (!user) {
    redirect('/login');
  }
  if (!allowedRoles.includes(user.role)) {
    redirect('/unauthorized');
  }
  return user;
}
