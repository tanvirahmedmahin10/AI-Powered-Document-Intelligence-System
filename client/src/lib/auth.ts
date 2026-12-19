import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { MongoClient } from 'mongodb';

const mongoUri =
  process.env.DATABASE_URL ||
  process.env.MONGODB_URI ||
  'mongodb://localhost:27017/doc_intelligence';

const globalForMongo = globalThis as unknown as { __mongoClient?: MongoClient };
const client = globalForMongo.__mongoClient ?? new MongoClient(mongoUri);
if (process.env.NODE_ENV !== 'production') {
  globalForMongo.__mongoClient = client;
}

const db = client.db();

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

export const auth = betterAuth({
  database: mongodbAdapter(db),
  secret: process.env.BETTER_AUTH_SECRET || 'dev-secret-change-in-production-32chars',
  baseURL: resolvedBaseUrl,
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
  },
});
