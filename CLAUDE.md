# Husher Wallet

Private payment links. The receiver picks a coin and address, the payer pays with any listed coin through a one-time
Husher deposit address. Node 24, TypeScript, Express 5, Prisma 6, MongoDB, plain HTML/CSS.

Node runs `src/` directly by stripping types, so only erasable TypeScript syntax works there. `client/` is compiled by
`tsc` into `public/js/`, which is generated: do not edit it.

- `npm run dev` runs everything with a throwaway MongoDB. `npm test` runs all tests; `npm run typecheck` checks types.
- `docs/HUSHER_API.md` is what we know about the Husher API. `docs/ARCHITECTURE.md` explains the design.

Rules that must not break:
- The payer never gets the receiver's coin, address, payout transaction or the Husher order ID, even on a link they own.
- The receiver never gets the payer's coin, deposit address or deposit transaction.
- The views at the end of `src/payments.ts` are the only shapes routes may return: never a database row or Husher response.
- Addresses, transactions and order IDs are stored encrypted (`...Enc`), erased as the schema says, and never logged.
- Amounts sent to Husher are always computed on the server.
- Stay on Prisma 6: version 7 has no MongoDB support, and version 8's is early access.
