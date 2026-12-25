// Runs the app with a throwaway MongoDB: no Docker, Atlas account or .env needed. Data is lost on exit.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
process.env.DATABASE_URL = mongo.getUri('husher_wallet');
process.env.HUSHER_API_KEY = ''; // Always simulated: real payments must not be recorded in a database that vanishes.
process.env.ENCRYPTION_KEY ||= randomBytes(32).toString('hex');
execSync('npx tsc -p client', { stdio: 'inherit' });
execSync('npx prisma db push --skip-generate', { stdio: 'inherit' });
await import('../src/server.ts');
