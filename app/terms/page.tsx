import type { Metadata } from "next"
import Link from "next/link"
import { LegalLinks, SupportEmail } from "@/components/legal/LegalLinks"
import { PRO_PRICES } from "@/lib/billing/plans"
import { REFUND_DAYS, SELLER, SELLER_PLACE } from "@/lib/legal"

export const metadata: Metadata = { title: "Terms of sale: Prompt Library" }

const link = "text-primary underline underline-offset-4"

// Public: linked from the footer, the pricing page, pack pages and Stripe Checkout.
export default function TermsPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Terms of sale</h1>
      <p className="text-muted-foreground">Last updated 18 December 2026</p>
      <p>These terms apply when you buy a prompt pack or a Pro subscription in Prompt Library.</p>

      <h2 className="pt-2 text-lg font-semibold">Who you&apos;re buying from</h2>
      <p>
        Prompt Library is sold by {SELLER}, {SELLER_PLACE}. That name appears on your receipt and card statement. To
        reach us, email <SupportEmail />.
      </p>

      <h2 className="pt-2 text-lg font-semibold">What you can buy</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong>A pack.</strong> One payment. The pack&apos;s prompts are added to your account and stay there for as
          long as your account and Prompt Library exist.
        </li>
        <li>
          <strong>Pro.</strong> A subscription at {PRO_PRICES.month.label} or {PRO_PRICES.year.label}. While you
          subscribe you can use every pack, including new ones, and you get a larger monthly AI allowance.
        </li>
        <li>
          <strong>An unlock code.</strong> If you bought a code from another shop, enter it on the Redeem Code page to
          add its pack to your account. Each code works once.
        </li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">Paying</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>Prices are in US dollars. The pack or plan page shows the price before you pay.</li>
        <li>Prices shown do not include VAT. If VAT applies, it is shown before you pay.</li>
        <li>
          Stripe takes the payment for us. We never see or store your card number. If your card is in another currency,
          your bank sets the exchange rate and may add a fee.
        </li>
        <li>You get access as soon as Stripe confirms the payment, usually within a few seconds.</li>
        <li>
          If you start Pro within 30 days of buying a pack here, the price you paid for the pack comes off your Pro
          payments.
        </li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">Pro renews until you cancel</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>Pro renews automatically each month or year, at the price shown when you subscribed.</li>
        <li>
          You can cancel at any time in Settings. Pro then stays active until the end of the period you&apos;ve paid for
          and doesn&apos;t renew.
        </li>
        <li>If we change the price of Pro, we&apos;ll email you before your next renewal so you can cancel first.</li>
        <li>When Pro ends, packs you bought separately stay yours. Packs you only had through Pro lock again.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">Refunds</h2>
      <p>
        You can get a full refund within {REFUND_DAYS} days of buying a pack or of your first Pro payment, for any
        reason. The details are in the{" "}
        <Link href="/refunds" className={link}>
          Refund policy
        </Link>
        .
      </p>

      <h2 className="pt-2 text-lg font-semibold">What you may do with the prompts</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          You may use pack prompts, and anything you make with them, for yourself and your business, including in work
          for your clients.
        </li>
        <li>
          You may not resell, publish or share the packs themselves, or share your account or unlock code so that other
          people can use them without buying.
        </li>
        <li>What you make with the prompts is yours.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">AI answers need checking</h2>
      <p>
        Prompts are instructions for AI models, and AI models make mistakes. Check an answer before you rely on it or
        send it to anyone. Nothing in a pack is legal, financial, medical or other professional advice.
      </p>

      <h2 className="pt-2 text-lg font-semibold">If something goes wrong</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          If you paid and didn&apos;t get access, email us and we&apos;ll put it right or refund you.
        </li>
        <li>
          We work to keep Prompt Library running, but we can&apos;t promise it will never be down. We may change or
          retire features. If we ever close the service, we&apos;ll give you notice and time to export your prompts.
        </li>
        <li>
          The most we owe you under these terms is what you paid us in the 12 months before the problem. This
          doesn&apos;t limit any rights the law gives you that can&apos;t be limited.
        </li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">The law that applies</h2>
      <p>
        These terms are governed by the laws of the United Arab Emirates as applied in the Emirate of Dubai, and the
        courts of Dubai settle any dispute. If you buy as a consumer, you keep any protections the law of your own
        country gives you.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Changes to these terms</h2>
      <p>
        If we change these terms we&apos;ll update the date at the top. The terms that apply to a purchase are the ones
        shown on the day you paid.
      </p>

      <LegalLinks className="pt-4" />
    </main>
  )
}
