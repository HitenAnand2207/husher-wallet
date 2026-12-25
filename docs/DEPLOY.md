# Deploy

## Free: Render + MongoDB Atlas (recommended)

1. **Database.** At mongodb.com/atlas create a free M0 cluster (512 MB). Add a database user. Under Network Access allow
   `0.0.0.0/0`, because Render's free plan has no fixed address; the password is what protects it, so make it long.
   Copy the connection string and add `/husher_wallet` before the `?`.
2. **Code.** Push this folder to a GitHub repository. `.env` is ignored by git; keep it that way.
3. **App.** On render.com choose New > Blueprint and pick the repository. It reads `render.yaml`.
4. **Settings.** Paste the connection string as `DATABASE_URL`. For `ENCRYPTION_KEY`, paste the output of:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Save that key somewhere safe. If it is lost, stored payout addresses cannot be read.
5. Leave `HUSHER_API_KEY` empty for a demo with simulated payments. That is the right choice for a portfolio: visitors can
   try the whole flow without real money.

A free Render service sleeps after 15 minutes without visitors and takes about a minute to wake, so open the site
shortly before showing it to someone.

## Real payments on your own computer

No Atlas account needed. Start the database, set `DATABASE_URL` as shown in `.env.example`, then:

```powershell
docker compose up -d --wait
```

```powershell
npm run db:push
```

```powershell
npm run build
```

```powershell
npm start
```

Payment links only open on this computer; hosting is what makes them work for other people.

## Going live with real funds

1. Get an API key from Husher and put it in a local `.env`.
2. Run `npm run check:husher`. It quotes every coin and creates no orders. Remove any coin marked `FAIL` from
   `src/assets.ts`; coins marked `PAUSED` are hidden automatically until Husher turns them back on.
3. Make one small payment between two wallets you own, and check that it arrives.
4. Set `HUSHER_API_KEY` on the host. The demo banner disappears.
5. Set up a support contact: the failed-payment message tells people to contact support. Check which money-transmission
   and identity-check rules apply where you operate before taking other people's payments.

## Alternatives

| Host | Cost | Fit |
|---|---|---|
| Render | Free, sleeps when idle | Simplest; `render.yaml` is ready |
| Azure App Service F1 | Free, 60 CPU minutes a day | Works for a demo; Microsoft does not support F1 for production |
| AWS ECS Express Mode | Paid | AWS's suggested replacement for App Runner, which is closed to new customers. Uses the `Dockerfile` |
| AWS EC2 or Lightsail | Paid, unless your account has credits | A plain server; you handle updates and HTTPS |
| AWS Amplify Hosting | Usage-based | Aimed at static sites and frameworks such as Next.js; the least natural fit here |
| Any Docker host | Varies | Use the `Dockerfile` |

On any host, set the variables in `.env.example` and run `npm run db:push` once to create the database indexes.
Set `TRUST_PROXY` to the number of proxies in front of the app. Too low, and all visitors share one rate limit; too high,
and visitors can fake their address.
