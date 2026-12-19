import { getAuth } from '@/lib/auth';

async function handleAuth(request: Request) {
  let auth: Awaited<ReturnType<typeof getAuth>>;
  try {
    auth = await getAuth();
  } catch (error) {
    console.error('Auth database connection failed', error instanceof Error ? error.name : 'Unknown error');
    return Response.json(
      { code: 'AUTH_DATABASE_UNAVAILABLE', message: 'Sign-in is temporarily unavailable. Please try again.' },
      { status: 503 }
    );
  }
  return auth.handler(request);
}

export { handleAuth as GET, handleAuth as POST };
