import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().optional(),
  MONGODB_URI: z.string().optional(),
  REDIS_URL: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemma-4-26b-a4b-it'),
  GEMINI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
  UPLOAD_DIR: z.string().default(process.env.VERCEL ? '/tmp/uploads' : './uploads'),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().max(200).default(50),
  MAX_FILES_PER_BATCH: z.coerce.number().int().positive().max(100).default(20),
});

export interface Env {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  CORS_ORIGIN: string;
  MONGODB_URI: string;
  REDIS_URL: string;
  GEMINI_API_KEY: string;
  GEMINI_MODEL: string;
  GEMINI_EMBEDDING_MODEL: string;
  UPLOAD_DIR: string;
  MAX_FILE_SIZE_MB: number;
  MAX_FILES_PER_BATCH: number;
}

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const parsed = rawEnvSchema.parse(raw);
  const mongoUri = parsed.DATABASE_URL || parsed.MONGODB_URI || 'mongodb://localhost:27017/doc_intelligence';

  if (!mongoUri.startsWith('mongodb://') && !mongoUri.startsWith('mongodb+srv://')) {
    throw new Error('DATABASE_URL / MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }

  return {
    NODE_ENV: parsed.NODE_ENV,
    PORT: parsed.PORT,
    CORS_ORIGIN: parsed.CORS_ORIGIN,
    MONGODB_URI: mongoUri,
    REDIS_URL: parsed.REDIS_URL,
    GEMINI_API_KEY: parsed.GEMINI_API_KEY,
    GEMINI_MODEL: parsed.GEMINI_MODEL,
    GEMINI_EMBEDDING_MODEL: parsed.GEMINI_EMBEDDING_MODEL,
    UPLOAD_DIR: parsed.UPLOAD_DIR,
    MAX_FILE_SIZE_MB: parsed.MAX_FILE_SIZE_MB,
    MAX_FILES_PER_BATCH: parsed.MAX_FILES_PER_BATCH,
  };
}

export const env: Env = parseEnv();
