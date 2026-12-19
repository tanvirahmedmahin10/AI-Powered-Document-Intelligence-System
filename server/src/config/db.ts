import mongoose from 'mongoose';
import { env } from './env.js';

let pendingConnection: ReturnType<typeof mongoose.connect> | undefined;

export async function connectDB(uri: string = env.MONGODB_URI): Promise<void> {
  if (mongoose.connection.readyState === 1) return;

  if (!pendingConnection) {
    mongoose.set('strictQuery', true);
    pendingConnection = mongoose
      .connect(uri, { serverSelectionTimeoutMS: process.env.VERCEL ? 5000 : 30000 })
      .finally(() => {
        pendingConnection = undefined;
      });
  }
  await pendingConnection;
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}
