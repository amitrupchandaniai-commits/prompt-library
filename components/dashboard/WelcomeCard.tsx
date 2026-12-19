import Link from "next/link"
import { Compass, Package, PlayCircle, Wand2, X } from "lucide-react"
import { dismissWelcome } from "@/app/(app)/dashboard/actions"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { WelcomeVideo } from "@/lib/welcome"

const STEPS = [
  {
    title: "Browse the free prompts",
    text: "Open Explore, find a prompt you like and save it to your library.",
    href: "/explore",
    label: "Open Explore",
    icon: Compass,
  },
  {
    title: "Try Prompt Builder",
    text: "Say what you want AI to do and get a complete, ready-to-use prompt.",
    href: "/prompt-builder",
    label: "Open Prompt Builder",
    icon: Wand2,
  },
  {
    title: "Look at Packs",
    text: "Sets of tested prompts for one kind of work, with free samples in each.",
    href: "/packs",
    label: "See Packs",
    icon: Package,
  },
] as const

/** Shown instead of the empty dashboard until the user has a prompt or dismisses it. */
export function WelcomeCard({ video }: { video: WelcomeVideo | null }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Welcome to Prompt Library</CardTitle>
        <CardDescription>Three quick ways to get started. Do them in any order.</CardDescription>
        <CardAction>
          <form action={dismissWelcome}>
            <Button type="submit" variant="ghost" size="sm">
              <X className="size-4" />
              Dismiss
            </Button>
          </form>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-5">
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.href} className="flex flex-col gap-3 rounded-lg border p-4">
              <div className="flex items-center gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {i + 1}
                </span>
                <p className="font-medium">{step.title}</p>
              </div>
              <p className="flex-1 text-sm text-muted-foreground">{step.text}</p>
              <Link href={step.href} className={buttonVariants({ variant: i === 0 ? "default" : "outline" })}>
                <step.icon className="size-4" />
                {step.label}
              </Link>
            </li>
          ))}
        </ol>

        {video && (
          <div className="space-y-3 rounded-lg border p-4">
            <p className="flex items-center gap-2 font-medium">
              <PlayCircle className="size-4" />
              Watch the 4-minute tour
            </p>
            {video.embedUrl ? (
              <iframe
                src={video.embedUrl}
                title="Prompt Library: the 4-minute tour"
                className="aspect-video w-full max-w-2xl rounded-md border"
                loading="lazy"
                allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                referrerPolicy="strict-origin-when-cross-origin"
              />
            ) : (
              <a
                href={video.url}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ variant: "outline" })}
              >
                Watch the tour
              </a>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
