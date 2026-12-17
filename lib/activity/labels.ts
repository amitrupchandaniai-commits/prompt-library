export const ACTION_LABELS: Record<string, string> = {
  "prompt.created": "Created a prompt",
  "prompt.updated": "Updated a prompt",
  "prompt.archived": "Archived a prompt",
  "prompt.unarchived": "Unarchived a prompt",
  "prompt.deleted": "Deleted a prompt",
  "prompt.version_restored": "Restored a previous prompt version",
  "collection.created": "Created a collection",
  "collection.deleted": "Deleted a collection",
  "scout_technique.deleted": "Deleted a technique",
  "source.created": "Added a Prompt Scout source",
  "source.enabled": "Enabled a source",
  "source.disabled": "Disabled a source",
  "source.deleted": "Deleted a source",
  "google.disconnected": "Disconnected Google",
  "scout_run.started": "Ran Prompt Scout",
  "trends.detected": "Ran trend detection",
  "export.completed": "Exported to Google Drive",
  "import.completed": "Imported prompts",
  "scout_candidate.approved": "Approved a Prompt Scout candidate",
  "scout_candidate.rejected": "Rejected a Prompt Scout candidate",
  "prompt_tests.run": "Ran prompt tests",
  "gallery.saved": "Saved a prompt from the gallery",
  "pack.code_redeemed": "Unlocked a pack with a code",
  "api_token.created": "Created an access token",
  "api_token.revoked": "Revoked an access token",
  "unlock_codes.created": "Created unlock codes",
}

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action
}
