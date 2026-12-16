export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-md border bg-card p-3 text-sm">
      {children}
    </p>
  )
}
