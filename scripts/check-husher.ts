// Read-only check of a real API key: quotes 100 USDT into every coin we list. Creates no orders.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
if (!process.env.HUSHER_API_KEY) throw new Error('Set HUSHER_API_KEY in .env first.');

const { findAsset } = await import('../src/assets.ts');
const { liveAssets } = await import('../src/payments.ts');
const { liveHusher } = await import('../src/husher.ts');
const usdt = findAsset('USDT:BSC')!;
const husher = liveHusher(process.env.HUSHER_API_KEY);

await Promise.all((await liveAssets(husher)).map(async (asset) => {
  const paused = `${asset.canPay ? '' : ' PAUSED for paying in'}${asset.canReceive ? '' : ' PAUSED for paying out'}`;
  try {
    const out = await husher.rate({ pay: usdt, receive: asset, sendAmount: '100' });
    const back = await husher.rate({ pay: asset, receive: usdt, receiveAmount: '100' });
    console.log(`ok    ${asset.id}  100 USDT buys ${out.receiveAmount}; 100 USDT costs ${back.sendAmount}${paused}`);
  } catch (err) {
    console.log(`FAIL  ${asset.id}  ${(err as Error).message}`);
  }
}));
