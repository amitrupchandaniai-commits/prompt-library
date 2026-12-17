"use client"

import { deleteTestCase, getTestRunOutputs, runPromptTests, saveTestCase } from "@/app/(app)/prompts/test-actions"
import { DEMO_TESTS_LOCKED_MESSAGE } from "@/lib/demo"
import type { TestRun } from "@/lib/prompt-tests/compare"
import { maxRunCostUsd } from "@/lib/prompt-tests/cost"
import { missingVariables } from "@/lib/prompt-tests/prompts"
import type { TestCase } from "@/lib/queries/prompt-tests"
import { detectVariables } from "@/lib/variables"
import { TestPanel } from "./TestPanel"

export function PromptTests({
  promptId,
  promptText,
  currentVersion,
  cases,
  runs,
  readOnly,
}: {
  promptId: string
  promptText: string
  currentVersion: number | undefined
  cases: TestCase[]
  /** Newest first. */
  runs: TestRun[]
  readOnly: boolean
}) {
  return (
    <TestPanel
      noun="prompt"
      intro={
        readOnly
          ? DEMO_TESTS_LOCKED_MESSAGE
          : "Check this prompt against sample inputs. An AI grader scores each answer from 0 to 10."
      }
      variables={detectVariables(promptText)}
      currentVersion={currentVersion}
      cases={cases}
      runs={runs}
      readOnly={readOnly}
      missing={(testCase) => missingVariables(promptText, testCase)}
      maxCostUsd={(model) => maxRunCostUsd(model, promptText, cases)}
      actions={{
        run: (model) => runPromptTests(promptId, model),
        saveCase: (caseId, input) => saveTestCase(promptId, caseId, input),
        deleteCase: (caseId) => deleteTestCase(promptId, caseId),
        loadOutputs: getTestRunOutputs,
      }}
    />
  )
}
