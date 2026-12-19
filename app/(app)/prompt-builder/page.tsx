import { requireSession } from "@/lib/dal"
import { getStyleSwitch } from "@/lib/queries/writing-style"
import { PromptBuilderClient } from "@/components/prompts/PromptBuilderClient"

export default async function PromptBuilderPage() {
  const user = await requireSession()
  return <PromptBuilderClient style={await getStyleSwitch(user.id)} />
}
