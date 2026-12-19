import { requireSession } from "@/lib/dal"
import { getPromptById } from "@/lib/queries/prompts"
import { getPackPromptText } from "@/lib/queries/packs"
import { getStyleSwitch } from "@/lib/queries/writing-style"
import { PromptImproverClient } from "@/components/prompts/PromptImproverClient"

export default async function PromptImproverPage({
  searchParams,
}: {
  searchParams: Promise<{ promptId?: string; packPromptId?: string }>
}) {
  const { promptId, packPromptId } = await searchParams
  const user = await requireSession()

  const prompt = promptId ? await getPromptById(user.id, promptId) : null

  // Row-level security returns the text only to someone who can read it. A pack
  // prompt is never changed here: the result can be copied or saved as your own.
  const packText = !prompt && packPromptId ? await getPackPromptText(packPromptId) : null
  const style = await getStyleSwitch(user.id)

  return (
    <PromptImproverClient
      promptId={prompt?.id}
      initialPromptText={prompt?.prompt_text ?? packText ?? undefined}
      style={style}
    />
  )
}
