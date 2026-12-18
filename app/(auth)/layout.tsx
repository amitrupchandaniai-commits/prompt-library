import { LegalLinks } from "@/components/legal/LegalLinks"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <span className="text-lg font-semibold tracking-tight">Prompt Library</span>
        </div>
        {children}
        <LegalLinks className="mt-6 justify-center" />
      </div>
    </div>
  )
}
