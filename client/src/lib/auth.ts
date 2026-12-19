import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { MongoClient } from 'mongodb';

const resolvedBaseUrl =
  process.env.BETTER_AUTH_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:3000');

const trustedOrigins = [
  'http://localhost:3000',
  'https://*.vercel.app',
  resolvedBaseUrl,
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
];

function createAuth(client: MongoClient) {
  return betterAuth({
    database: mongodbAdapter(client.db()),
    secret: process.env.BETTER_AUTH_SECRET || 'dev-secret-change-in-production-32chars',
    baseURL: resolvedBaseUrl,
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
    },
  });
}

let authPromise: Promise<ReturnType<typeof createAuth>> | undefined;

export async function getAuth() {
  if (!authPromise) {
    const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI;
    if (!mongoUri && process.env.VERCEL) {
      throw new Error('Set DATABASE_URL for the Vercel deployment');
    }

    const client = new MongoClient(mongoUri || 'mongodb://localhost:27017/doc_intelligence', {
      serverSelectionTimeoutMS: 5000,
    });
    const connection = client.connect().then(createAuth);
    authPromise = connection;

    const clearConnection = () => {
      if (authPromise === connection) authPromise = undefined;
    };
    client.once('topologyClosed', clearConnection);
    void connection.catch(async () => {
      clearConnection();
      await client.close().catch(() => {});
    });
  }
  return authPromise;
}
