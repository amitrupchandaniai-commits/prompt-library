# Deployment Checklist

Manual steps for shipping a change to production. This app has no CD — deploys
are always a deliberate action via the Vercel CLI, never automatic on push.

## Before deploying

- [ ] `npx tsc --noEmit && npm run lint && npx vitest run && npm run build` all green locally.
- [ ] Any new/changed Supabase migration has been applied to the production
  project via `apply_migration` (or the Supabase CLI) — **before** the code
  that depends on it ships, since Vercel's build doesn't run migrations itself.
  `0022_packs_and_pro.sql` is one of these: without it every AI feature
  refuses to run and the packs, pricing and settings pages fail.
- [ ] If a scheduled Trigger.dev task changed (`trigger/*.ts`), deploy it
  separately: `npx trigger.dev@4.5.16 deploy --env prod --skip-update-check`.
  Ordinary app deploys never touch Trigger.dev.
- [ ] Cross-check required env vars against `.env.example` — anything new
  needs to exist in Vercel (Project → Settings → Environment Variables,
  Production) before the deploy that starts relying on it. `NEXT_PUBLIC_*`
  vars are baked in at build time, so adding one requires a fresh deploy to
  take effect, not just a redeploy of the same build.
- [ ] If `e2e/` tests changed, run `npm run test:e2e` locally at least once —
  not part of CI (see below), so it's on the deployer to have run it.

## Deploying

```
git push                          # after committing
npx vercel --prod                 # builds + deploys to production
```

Confirm the CLI reports `"status": "ok"` and `"readyState": "READY"`.

## After deploying — smoke test

- [ ] Sign in (password or Google) works.
- [ ] Create a prompt, confirm it saves and appears in `/prompts`.
- [ ] `/explore` loads with gallery content.
- [ ] `/costs` loads without error.
- [ ] `/packs`, `/pricing` and `/settings` load, and Settings shows the plan and AI use.
- [ ] If billing was touched: one test-mode purchase (docs/PACKS_AND_BILLING.md).
- [ ] If Google Sheets/Drive sync was touched: check `/settings` for the
  connection status.

## CI

`.github/workflows/ci.yml` runs `tsc`, lint, `vitest`, and `build` on every
push/PR — it does **not** deploy anything and does **not** run the e2e suite
(the latter needs a live Supabase test account and a real dev server; running
it in CI would mean either a flaky/costly setup or storing real secrets in
GitHub Actions for a personal project, neither of which is worth it yet). A
green CI run is a necessary check before merging, not a substitute for the
manual steps above.

## Rollback

Vercel keeps every prior deployment. If a production deploy causes a
regression: Vercel dashboard → Deployments → find the last known-good
deployment → **Promote to Production** (instant, no rebuild). Then fix the
issue locally and redeploy through the normal flow above.
