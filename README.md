# Husher Wallet

Pay or get paid in crypto without either person seeing the other's wallet address.

You ask for 100 USDT and choose to receive SOL. You share a link. The payer opens it and pays with BTC, USDT or another
listed coin. SOL arrives in your wallet. The payer never learns your address or your coin, and you never learn theirs.

Sending works too: create a send link, and your receiver enters their own coin and address, which you never see.

**[Try the live demo](https://husher-wallet.onrender.com)**. Payments are simulated, so no crypto is needed. The free host
sleeps when idle, so the first visit can take about a minute.

![Landing page: choose an amount and the coin you receive, with your address shown covered, as the payer sees it](docs/images/landing.png)

![Payment page with a one-time deposit address and live progress](docs/images/payment.png)

This is an independent portfolio project built on the Husher API. The look is inspired by husher.io, but it is not run by,
or affiliated with, Husher.

## Run it yourself in two minutes

You need Node 24. No database, API key or crypto: this runs a throwaway MongoDB and simulated payments that finish in
about 40 seconds.

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:3000, create a link, then open the link and "pay" it. Data is lost when you stop it. This mode stays
simulated even if `.env` has a Husher key; real payments need `npm start` and a real database.

## Problems worth a look

- **Hiding an address takes more than hiding an address.** Order IDs, tracker links and transaction hashes from the
  exchange each lead back to one. Every response goes through a view that lists its allowed fields
  ([`src/payments.ts`](src/payments.ts)), and the tests read everything each side was ever sent, plus the raw database,
  looking for leaks ([`test/privacy.test.ts`](test/privacy.test.ts)).
- **Keep less data.** Addresses are encrypted with AES-256-GCM and erased when they are no longer needed.
- **Two people paying one link at the same moment.** A single atomic update reserves the link, so only one gets a deposit
  address ([`test/links.test.ts`](test/links.test.ts)).
- **An API that quotes coins it cannot deliver.** The exchange returns prices for coins it has paused. Testing against the
  real API showed this; the docs do not mention it. The app checks availability separately
  ([`docs/HUSHER_API.md`](docs/HUSHER_API.md)).
- **Mistyped addresses lose money.** Checksums are verified for Bitcoin, Litecoin, Dogecoin, Tron and EVM addresses
  ([`src/address.ts`](src/address.ts)).

## Built with

TypeScript, Node.js 24, Express 5, Prisma, MongoDB, and the
[Husher exchange API](https://api-docs.husher.net/api-docs/). The pages are plain HTML, CSS and TypeScript.

```powershell
npm test
```

## Status

Live quotes and coin availability are checked against the real Husher API. Creating a real order and receiving a real
payout have not been tested yet.

It hides the two people from each other. It does not make payments untraceable: blockchains are public, and the exchange
knows both addresses. [Architecture and privacy limits](docs/ARCHITECTURE.md) covers this, and
[Deployment](docs/DEPLOY.md) covers hosting.
