/** Who sells Prompt Library. The Stripe account is in this name. */
export const SELLER = "Viola Electronics Trading LLC"
export const SELLER_PLACE = "Dubai, United Arab Emirates"

/** Empty until the owner confirms the address; the pages then show a placeholder. */
export const SUPPORT_EMAIL = ""

/** Days after a payment in which it's refunded in full, for any reason. */
export const REFUND_DAYS = 14

export const LEGAL_LINKS = [
  { href: "/terms", label: "Terms of sale" },
  { href: "/refunds", label: "Refund policy" },
] as const
