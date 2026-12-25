# Husher API notes

Source: https://api-docs.husher.net/api-docs/ (OpenAPI 1.0.0, read 25 December 2026). Base URL: `https://api.husher.net`.

## Authentication

Send the key in an `x-api-key` header. The docs only show this on some endpoints, but all four we called without a key,
including quotes and the provider list, returned `401 {"code":"API_KEY_MISSING"}`. There is no documented sandbox.

Responses are normally `{ "success": true, "data": ... }` or `{ "success": false, "message": "..." }`.

## Endpoints

| Group | Endpoint | What it does |
|---|---|---|
| Exchange | `GET /api/v1/husher/rate` | Quote by send or receive amount; `provider` is `floating`, `fixed` or `private` |
| | `GET /api/v2/husher/currencies` | Supported coins, and whether each can be paid in or out |
| | `POST /api/v1/husher/create` | Standard swap. Floating: 3 hours to deposit. Fixed: 15 minutes, needs a refund address |
| | `GET /api/v1/husher/status/{id}` | `pending, confirmed, exchanging, withdraw, completed, expired, failed, refund` |
| Private | `POST /api/v1/exchange/private/create` | Private swap; returns only an order ID. Can split across providers with delays |
| | `GET /api/v1/exchange/private/order/{id}` | Deposit address and status |
| Multi | `POST /api/v1/multi-exchange/rate` | Quote for several recipients by percentage |
| | `POST /api/v1/multi-exchange` | One deposit paid out to up to 1,000 recipients |
| | `GET /api/v1/multi-exchange/{id}` | Order and per-recipient status |
| | `POST /api/v1/multi-exchange/recipient/{id}/execute-instantly` | Skip a recipient's delay |
| | `GET /api/v1/multi-exchange/providers`, `/minimum-withdrawals` | Provider list and minimums |
| Batch | `POST /api/v1/batch-order/create` | Up to 100 deposit addresses feeding one payout |
| | `GET /api/v1/batch-order/{id}`, `POST .../add-addresses`, `POST .../execute` | Track, extend, run |
| Partner | `/api/v1/api-key/external-users` (POST, GET, PATCH, DELETE) | Per-customer fees. DELETE also deletes that user's orders |
| | `GET /api/v1/user/api-key-orders/external-user/{id}` | Paged orders for one customer |
| Direct | `POST /api/v1/kucoin/create`, `/bybit/create` and their `/status/{id}` | Swap through one named exchange |

## What Husher Wallet uses

1. `rate` with `provider=private`, to price the payment.
2. `exchange/private/create`, with the receiver's address.
3. `exchange/private/order/{id}`, for the deposit address and then the status.

Private statuses: `Awaiting Deposit, Confirming Deposit, Exchanging, Ready for Withdrawal, Sending, Complete, Failed,
partially_completed`.

## Where addresses would leak

- An order response contains **both** `sendAddress` and `receiveAddress`.
- `trackPageUrl` and the order ID lead to Husher's own tracking page for that order.
- `hashIn` leads to the payer's address on a block explorer; `hashOut` leads to the receiver's.

So none of these pass through. See `docs/ARCHITECTURE.md`.

## Confirmed with a real key (25 December 2026, quotes only)

- `provider=private` quotes work with both `amountType=send` and `receive`, and for USDT to USDT.
- All 14 coins in `src/assets.ts` are quoted with our network codes. Tron is `TRX`.
- `currencies` returns `{ updatedAt, networks: [{ token, network, deposit, withdraw }] }`.
- **Quotes succeed for coins whose `deposit` or `withdraw` is off.** The app checks these flags, cached for a minute.
- The minimum is 12 USDT; a lower amount returns 400 `Minimum amount 12.00000000 USDT`.
- USDT quotes showed a 0.5% exchange fee plus a network fee that depends on the payout chain.

## Not confirmed: needs a real order

- Creating an order, reading its status, and the payout itself.
- What happens to a private order that is underpaid or paid late. No deadline or refund rule is documented.

`npm run check:husher` repeats the quote checks and lists paused coins. It creates no orders.
