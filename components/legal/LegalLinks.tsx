import Link from "next/link"
import { cn } from "@/lib/utils"
import { LEGAL_LINKS, SUPPORT_EMAIL } from "@/lib/legal"

/** The Terms and Refund policy links, for footers. */
export function LegalLinks({ className }: { className?: string }) {
  return (
    <footer className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {LEGAL_LINKS.map((link) => (
        <Link key={link.href} href={link.href} className="underline-offset-4 hover:underline">
          {link.label}
        </Link>
      ))}
    </footer>
  )
}

/** One sentence for next to a buy button. */
export function LegalNote({ className }: { className?: string }) {
  return (
    <p className={cn("text-muted-foreground", className)}>
      By paying you agree to the{" "}
      <Link href="/terms" className="text-primary underline underline-offset-4">
        Terms of sale
      </Link>
      . See the{" "}
      <Link href="/refunds" className="text-primary underline underline-offset-4">
        Refund policy
      </Link>
      .
    </p>
  )
}

export function SupportEmail() {
  if (!SUPPORT_EMAIL) return <strong>[support email to be added]</strong>
  return (
    <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary underline underline-offset-4">
      {SUPPORT_EMAIL}
    </a>
  )
}
