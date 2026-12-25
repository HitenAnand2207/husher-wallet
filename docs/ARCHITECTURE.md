# Architecture

```
Link creator   /app            ─┐
Payer          /pay/:slug      ─┼─ Express API ─┬─ Husher private exchange (simulated without an API key)
Receiver       /claim/:slug    ─┘               └─ MongoDB
```

One Express process serves the pages and the API, so there is one thing to deploy. Node 24 runs the server's TypeScript
directly; `tsc` compiles the browser code. Both sides share the response types in `src/types.d.ts`.

## Two kinds of link

- **Request:** the receiver creates it with their coin and address, and shares it. Anyone with the link can pay.
- **Send:** the payer creates it and shares it. The first person to open it enters a coin and address; only the creator
  can pay. The creator should confirm the right person claimed it before paying.

## A payment

1. The receiver's address is checked and encrypted.
2. The payer picks a coin. The server works out how much of the receiver's coin the USDT amount buys, then how much of
   the payer's coin buys that.
3. "Get payment address" prices it again, reserves the link for an hour, creates a Husher order and shows its deposit address.
4. The payer's page polls every 5 seconds. The server asks Husher at most every 4 seconds per payment.
5. Husher pays the receiver. Husher Wallet never holds coins or keys. The payout address is then erased.

The reservation is a single atomic database update, so two people cannot both get an address for one link. Switching coin,
expiry and cancelling all hide the old deposit address. Husher has no documented way to cancel an order, so money sent to
an old address may still be delivered.

Status updates happen when someone looks at a page. That avoids a background worker, which free hosts put to sleep.

## Who sees what

| | Payer | Receiver |
|---|---|---|
| Amount in USDT, note, link creator's display name | Yes | Yes |
| Receiver's coin, address, payout transaction | **No** | Yes, except the transaction on send links |
| Payer's coin, deposit address | Yes | **No** |
| Deposit transaction | Not returned or stored | Not returned or stored |
| Husher order ID and tracking page | Never leaves the server | Never leaves the server |

The view functions at the end of `src/payments.ts` list allowed fields, so a new Husher field cannot leak by accident.

## What is stored

| Data | How | Until |
|---|---|---|
| Payout address | Encrypted | Paid or cancelled |
| Deposit address | Encrypted | Deposit seen |
| Payout transaction link | Encrypted; request links only | Kept, so the receiver can look it up |
| Husher order ID | Encrypted | Kept, for support |
| Address fingerprint | Keyed one-way hash | Kept, to warn when an address is reused |

Addresses and order IDs are also removed from error logs. Database backups may keep older encrypted copies.

## What this does not hide

- **Blockchains are public.** Someone comparing times and amounts could link the two transactions.
- **Husher knows both addresses**, because it makes the payout.
- **The server handles the address** before encrypting it, so whoever runs it, with the key, could read active ones.

Husher can also split a payout with time delays. That is deliberately not used: its effect is to hide money from tracing
rather than to keep two people's addresses private, and it could put the operator in breach of money-laundering rules.

## Security

- AES-256-GCM encryption, with the key in the environment and not the database.
- Address checks: checksums for Bitcoin, Litecoin, Dogecoin, Tron and mixed-case EVM. Solana addresses and all-lowercase
  EVM addresses have no checksum, so a typo there can pass.
- Passwords: scrypt with a salt. Sessions: random tokens in HttpOnly, SameSite=Lax cookies, stored hashed.
- Rate limits on login, quotes, claims and order creation. They are held in memory, so they reset on restart and are per
  process.
- Strict Content-Security-Policy, no third-party scripts or fonts, and all user text escaped.

## Main files

| File | Role |
|---|---|
| `src/app.ts` | Routes, accounts, input checks, errors |
| `src/payments.ts` | Pricing, reservations, status, and the views that enforce privacy |
| `src/husher.ts` | The Husher client and its simulated twin |
| `src/address.ts`, `src/assets.ts` | Address checks and the coin list |
| `src/secrets.ts` | Encryption, fingerprints, password hashing, random IDs |
| `client/` | Browser code, one file per page |
