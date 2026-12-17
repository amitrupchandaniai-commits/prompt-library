"use client"

import { deleteChainTestCase, getChainRunOutputs, runChainTests, saveChainTestCase } from "@/app/(app)/chains/actions"
import { TestPanel } from "@/components/prompt-tests/TestPanel"
import { chainProblem, chainVariables, missingChainValues, type ChainStep } from "@/lib/chains/chain"
import { maxChainTestCostUsd } from "@/lib/chains/cost"
import { DEMO_CHAINS_LOCKED_MESSAGE } from "@/lib/demo"
import type { TestRun } from "@/lib/prompt-tests/compare"
import type { TestCase } from "@/lib/queries/prompt-tests"

export function ChainTests({
  chainId,
  steps,
  currentVersion,
  cases,
  runs,
  readOnly,
}: {
  chainId: string
  steps: ChainStep[]
  currentVersion: number
  cases: TestCase[]
  /** Newest first. */
  runs: TestRun[]
  readOnly: boolean
}) {
  return (
    <TestPanel
      noun="chain"
      intro={
        readOnly
          ? DEMO_CHAINS_LOCKED_MESSAGE
          : "Check the whole chain against sample inputs. An AI grader scores the final answer from 0 to 10."
      }
      canRun={chainProblem(steps) === null}
      variables={chainVariables(steps)}
      currentVersion={currentVersion}
      cases={cases}
      runs={runs}
      readOnly={readOnly}
      missing={(testCase) => missingChainValues(steps, testCase)}
      maxCostUsd={(model) => maxChainTestCostUsd(model, steps, cases)}
      actions={{
        run: (model) => runChainTests(chainId, model),
        saveCase: (caseId, input) => saveChainTestCase(chainId, caseId, input),
        deleteCase: (caseId) => deleteChainTestCase(chainId, caseId),
        loadOutputs: getChainRunOutputs,
      }}
    />
  )
}
