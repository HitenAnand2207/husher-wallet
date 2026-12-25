import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

// Imported after .env is loaded, because these modules read the environment as they load.
const { createApp } = await import('./app.ts');
const { db } = await import('./db.ts');
const { demoHusher, liveHusher } = await import('./husher.ts');

const { HUSHER_API_KEY, PORT = 3000 } = process.env;
const husher = HUSHER_API_KEY ? liveHusher(HUSHER_API_KEY) : demoHusher();

const server = createApp(husher).listen(PORT, (err) => {
  if (err) throw err;
  console.log(`Husher Wallet on http://localhost:${PORT} (${husher.demo ? 'demo: simulated payments' : 'LIVE: real funds'})`);
});

process.on('SIGTERM', () => server.close(() => db.$disconnect()));
