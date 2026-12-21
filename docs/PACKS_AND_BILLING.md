# Packs, Pro and billing

## What each person can read

| | Free samples | Core prompts | Workflow kits |
|---|---|---|---|
| Any signed-in user, including the demo account | Yes | No | No |
| Bought or redeemed the core pack | Yes | That pack | No |
| Bought or redeemed the pack with workflow kits | Yes | That pack | That pack |
| Pro | Yes | Every published pack | Every published pack |
| Admin | Yes | Every pack, drafts included | Every pack, drafts included |

Row-level security enforces this in the database (migrations `0022_packs_and_pro.sql` and `0029_admin_pack_preview.sql`). To preview a draft pack, sign in as the admin and open `/packs/<slug>`. Previewing isn't owning: the admin still sees the buy buttons, and can only rate prompts they have.

Purchases and codes last forever. Pro lasts as long as the subscription.

## Loading a pack

**This repository is public. Never commit pack prompts.** Keep the spreadsheet in `packs-private/`, which git ignores along with every `.xlsx` and `.csv` file.

Columns: `Title` and `Prompt` (required), `Purpose`, `Example input`, `Tip`, `Framework`, `Free sample` (yes/no), `Section` (core/kit, core if blank).

```bash
# Shows what would change, and changes nothing
npm run load-pack -- packs-private/my-pack.xlsx --slug my-pack --name "My Pack"
# Saves it as a draft
npm run load-pack -- packs-private/my-pack.xlsx --slug my-pack --name "My Pack" --apply
# Puts it on sale
npm run load-pack -- packs-private/my-pack.xlsx --slug my-pack --publish --apply
```

Other options: `--description "..."`, `--core-price 29`, `--kit-price 49` (or `none`), `--unpublish`. It writes to the database named in `.env.local`.

Re-running updates prompts by title and adds new ones. It never deletes. Renaming a title therefore adds a second prompt, so delete the old one in Supabase.

## Testing a pack

`npm run test-pack -- my-pack` tries each prompt on Haiku 5.5 and Sonnet 5.5 with its example input, grades both answers from 0 to 10 with the prompt test grader, and saves the best answer, its score and its model. The pack page shows them to anyone who can read the prompt. Both models' scores, the grader's reasons and the full answers are added to `packs-private/test-results/my-pack.jsonl`, which Git ignores.

It shows the plan and the highest possible cost, and spends nothing, until you add `--run`. It won't start a prompt that could take the total over $3 (`--budget` changes this). Already scored prompts are skipped unless you add `--redo`.

`--runs 3` tries each prompt 3 times on each model and grades every run (1 if left out). For each model the script saves its lowest score across the runs (`haiku_score`, `sonnet_score`) and the number of runs (`test_runs`, migration 0032). The test score on the pack page is the higher of those two, and the example answer is the better model's best-scored one. Every run is added to the results file.

`--only 16,17,44` tests just the prompts at those positions in the pack, whether or not they already have a score.

- Example inputs must look like `PRODUCT = wallet; PRICE = $35`, with every variable in the prompt.
- Give real sample data. An example like "60 pasted bank lines" leaves the model guessing. The script lists these, and `--skip-described` leaves them out.
- Calls are logged in `ai_usage_log` as `pack_test` and `pack_test_grader`, under no user. They count toward the site-wide daily cap, so users may hit it sooner that day.
- Editing a prompt or its example input clears its old result.

## Stripe setup

Do this in test mode (Stripe also calls it a sandbox) first, then again in live mode.

1. **Product:** create "Prompt Library Pro" with two recurring prices, $12 a month and $99 a year, in USD. Packs need no Stripe product: their prices are in the `packs` table.
2. **Webhook:** add an endpoint for `https://<your site>/api/stripe/webhook` with these events:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`
3. **Customer portal:** open Settings → Billing → Customer portal and save it once. Allow customers to cancel and to update their card. Leave switching plans off.
4. **Failed payments:** in the billing settings, choose to cancel the subscription when all retries fail.

Then set these in Vercel (Production) and, for local testing, `.env.local`:

| Variable | Value |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…`, later `sk_live_…` |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from the webhook endpoint |
| `STRIPE_PRICE_PRO_MONTHLY` | `price_…` for $12 a month |
| `STRIPE_PRICE_PRO_YEARLY` | `price_…` for $99 a year |
| `SITE_DAILY_AI_CAP_USD` | e.g. `5` (5 if not set) |

`NEXT_PUBLIC_SITE_URL` and `SUPABASE_SERVICE_ROLE_KEY` must also be set. No publishable key is needed.

## Test mode

With an `sk_test_` key, **only the admin can check out**, and the webhook ignores test payments from anyone else. Other users see "Buying opens soon". Codes work for everyone.

To test locally, use the [Stripe CLI](https://docs.stripe.com/stripe-cli):

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook   # prints the whsec_ to use
npm run dev
```

Test card: `4242 4242 4242 4242`, any future date, any CVC. `4000 0000 0000 0341` is accepted at checkout but fails on later charges.

1. Buy a core pack on `/packs/<slug>`. The core prompts unlock, and the kits are offered for the difference.
2. Open `/pricing`. The credit note shows. Start Pro and check the discount on Stripe's page.
3. Open `/settings` and choose Manage subscription. Cancel it. Pro stays until the end of the period.
4. In Stripe, cancel the subscription immediately. Pro ends.
5. In Stripe, refund the pack. Its prompts lock again.
6. In Admin → Unlock codes, create a batch. Redeem one code from another account, then try it again: it is refused.

## Going live

1. Vercel's Hobby plan is for non-commercial use only. Move to Vercel Pro first.
2. Repeat the Stripe setup in live mode and replace all four Stripe variables, then redeploy.

Switching to an `sk_live_` key is what opens checkout to everyone. Test and live records are kept apart: test purchases never count as credit, and test events are ignored.

## Rules worth knowing

- **Credit:** buying a pack through Stripe gives its price off Pro for 30 days. Yearly gets it on the first bill. Monthly spreads it ($29 is $9.67 off for 3 months, $49 is $9.80 off for 5), because more than one bill's worth would be lost. With several packs, the credit is for one: the one that cost most. Each purchase can be used once. Etsy and Gumroad codes don't count.
- **Kit upgrade:** someone who owns the core pack pays the difference for the kits.
- **Renewals:** Pro has 3 spare days at the end of each period, in case Stripe's message is late. After a failed renewal it lasts 7 days while Stripe retries.
- **Pack refunds:** a full refund ends access, a partial one doesn't. If the credit was already used, cancel or adjust the subscription in Stripe yourself.
- **Pack disputes:** access stops while a dispute is open and returns if you win.
- **Pro refunds:** refunding a Pro payment in full cancels the subscription in Stripe and ends Pro at once. A partial refund changes nothing.
- **Pro disputes:** these don't end Pro. Cancel the subscription in Stripe.
- **Codes:** only a hash is stored, so a batch can be downloaded only once, when it's created.

## If something looks wrong

Stripe's webhook page lists every delivery. A failed one (500) is retried by Stripe, and can be resent by hand. Resending is always safe.
