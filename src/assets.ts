import type { Asset } from './types.d.ts';

const NETWORKS = {
  BTC: 'Bitcoin', ETH: 'Ethereum', BSC: 'BNB Smart Chain', SOL: 'Solana',
  TRX: 'Tron', LTC: 'Litecoin', DOGE: 'Dogecoin',
};

// shortcut: fixed list, because each network needs an address check; extend when a user asks for a coin.
// Run `npm run check:husher` to confirm Husher quotes every entry.
const LIST: [string, keyof typeof NETWORKS][] = [
  ['USDT', 'BSC'], ['USDT', 'TRX'], ['USDT', 'ETH'], ['USDT', 'SOL'],
  ['USDC', 'BSC'], ['USDC', 'ETH'], ['USDC', 'SOL'],
  ['BTC', 'BTC'], ['ETH', 'ETH'], ['SOL', 'SOL'], ['BNB', 'BSC'],
  ['TRX', 'TRX'], ['LTC', 'LTC'], ['DOGE', 'DOGE'],
];

export const ASSETS: Asset[] = LIST.map(([token, network]) => ({
  id: `${token}:${network}`, token, network, networkName: NETWORKS[network],
}));

export const findAsset = (id: unknown) => ASSETS.find((a) => a.id === id);
