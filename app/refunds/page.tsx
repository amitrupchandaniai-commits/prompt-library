import type { Metadata } from "next"
import { LegalLinks, SupportEmail } from "@/components/legal/LegalLinks"
import { REFUND_DAYS, SELLER, SELLER_PLACE } from "@/lib/legal"

export const metadata: Metadata = { title: "Refund policy: Prompt Library" }

// Public: linked from the footer, the pricing page, pack pages and Stripe Checkout.
export default function RefundsPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Refund policy</h1>
      <p className="text-muted-foreground">Last updated 18 December 2026</p>
      <p>
        Prompt Library is sold by {SELLER}, {SELLER_PLACE}. This policy covers packs and Pro subscriptions bought in
        Prompt Library.
      </p>

      <h2 className="pt-2 text-lg font-semibold">{REFUND_DAYS} days, any reason</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong>Packs.</strong> You can get a full refund within {REFUND_DAYS} days of buying a pack.
        </li>
        <li>
          <strong>Pro.</strong> You can get a full refund within {REFUND_DAYS} days of your first Pro payment, monthly
          or yearly.
        </li>
      </ul>
      <p>You don&apos;t need to give a reason.</p>

      <h2 className="pt-2 text-lg font-semibold">Cancelling Pro</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>You can cancel Pro at any time in Settings.</li>
        <li>After you cancel, Pro stays active until the end of the period you&apos;ve already paid for.</li>
        <li>
          Renewal payments aren&apos;t refunded. To avoid the next one, cancel before your renewal date, which is shown
          in Settings.
        </li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">How to ask for a refund</h2>
      <p>
        Email <SupportEmail /> from the address on your Prompt Library account and tell us what you&apos;d like
        refunded. We reply within 2 working days.
      </p>

      <h2 className="pt-2 text-lg font-semibold">What happens next</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          The money goes back to the card or payment method you used. Banks usually take 5 to 10 working days to show
          it.
        </li>
        <li>A refunded pack locks again. A refunded Pro subscription ends straight away.</li>
        <li>Your own prompts and the rest of your account aren&apos;t affected.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">Codes bought from another shop</h2>
      <p>
        If you bought an unlock code somewhere else, the shop that sold it took your payment, so please ask that shop
        for the refund.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Your legal rights</h2>
      <p>
        This policy adds to any refund rights the law of your country gives you. It doesn&apos;t replace them.
      </p>

      <LegalLinks className="pt-4" />
    </main>
  )
}
