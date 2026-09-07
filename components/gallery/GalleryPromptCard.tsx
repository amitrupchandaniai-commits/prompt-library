"use client"

import Link from "next/link"
import { Copy } from "lucide-react"
import { toast } from "sonner"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import type { listGalleryPrompts } from "@/lib/queries/gallery"

type GalleryPrompt = Awaited<ReturnType<typeof listGalleryPrompts>>["prompts"][number]

export function GalleryPromptCard({
  prompt,
  alreadySaved,
}: {
  prompt: GalleryPrompt
  alreadySaved: boolean
}) {
  return (
    <Card className="flex flex-col gap-3 py-4 transition-shadow hover:shadow-md">
      <CardHeader>
        <h3 className="truncate font-medium">{prompt.title}</h3>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {prompt.description ? (
          <p className="line-clamp-2 text-sm text-muted-foreground">{prompt.description}</p>
        ) : (
          <p className="line-clamp-2 rounded-md bg-muted/60 px-2 py-1.5 font-mono text-xs text-muted-foreground">
            {prompt.prompt_text}
          </p>
        )}

        <div className="flex flex-wrap gap-1.5">
          {prompt.categories?.name && <Badge variant="secondary">{prompt.categories.name}</Badge>}
          {prompt.tags.slice(0, 3).map((tag) => (
            <Badge key={tag} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>

        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(prompt.prompt_text)
              toast.success("Prompt copied to clipboard")
            }}
          >
            <Copy className="size-3.5" />
            Copy
          </Button>
          <Link href={`/explore/${prompt.id}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
            Open
          </Link>
          {alreadySaved ? (
            <span className="self-center text-xs text-muted-foreground">Already saved</span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
