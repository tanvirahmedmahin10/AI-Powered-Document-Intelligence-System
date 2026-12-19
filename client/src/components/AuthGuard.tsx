'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { authClient } from '@/lib/auth-client';

const AUTH_ROUTES = ['/login', '/register'];

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  const isAuthPage = AUTH_ROUTES.some((route) => pathname.startsWith(route));

  useEffect(() => {
    if (isPending) return;
    if (!session?.user && !isAuthPage) {
      router.replace('/login');
    } else if (session?.user && isAuthPage) {
      router.replace('/');
    }
  }, [session, isPending, isAuthPage, router]);

  if (isPending) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Checking session...
      </div>
    );
  }

  if (!session?.user && !isAuthPage) {
    return null;
  }

  return <>{children}</>;
}
