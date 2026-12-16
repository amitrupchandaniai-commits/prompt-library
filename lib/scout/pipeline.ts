import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"
import { getAIProvider } from "@/lib/ai"
import { logAiUsage } from "@/lib/ai/usage"
import { generateEmbedding } from "@/lib/ai/embeddings"
import { htmlToText } from "./html"
import { fetchFeedItems, fetchPageItem } from "./rss"
import { saveTechniques } from "./techniques"
import { hashContent } from "./content-hash"
import { checkForInjection } from "./security-filter"
import { CandidateAnalysisSchema, SCOUT_SYSTEM_PROMPT } from "./analyze"
import { syncRunToGoogle } from "@/lib/google/sync"

export type ScoutConfig = {
  maxSources: number
  maxItemsPerSource: number
  minQualityScore: number
}

export const DEFAULT_SCOUT_CONFIG: ScoutConfig = {
  // Kept deliberately small: a real run (3 sources x 5 items, each item
  // potentially costing an RSS fetch + an LLM analyze call + an embedding call)
  // exceeded Vercel's function time limit on a live test and got killed by the
  // platform mid-run, which the code's own error handling can't catch or
  // recover from. Raise these once timing headroom is confirmed.
  maxSources: 2,
  maxItemsPerSource: 2,
  // Below this, a candidate is auto-inserted as review_status "rejected" and
  // never reaches the review queue at all — lowered from 60 so more
  // borderline candidates surface for a human decision instead of being
  // silently discarded before anyone sees them.
  minQualityScore: 50,
}

/** The weekly Trigger.dev job has 15 minutes, not one, so it can get through more sources. */
export const WEEKLY_SCOUT_CONFIG: ScoutConfig = { ...DEFAULT_SCOUT_CONFIG, maxSources: 8 }

const MAX_ANALYSIS_TOKENS = 4096

const DUPLICATE_REJECT_THRESHOLD = 0.95
const DUPLICATE_FLAG_THRESHOLD = 0.85

function overallScore(scores: CandidateAnalysisScores): number {
  const values = Object.values(scores)
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)
}

type CandidateAnalysisScores = {
  clarity: number
  specificity: number
  context: number
  structure: number
  reusability: number
  originality: number
  practicalValue: number
}

/**
 * Takes an injected Supabase client so this can run from two different contexts:
 * a Next.js Server Action (session-scoped client, called via the manual "Run now"
 * button) or a Trigger.dev scheduled job (service-role client — there's no session
 * to build a client from in a headless job).
 */
export async function runPromptScout(
  supabase: SupabaseClient<Database>,
  userId: string,
  config: ScoutConfig = DEFAULT_SCOUT_CONFIG
) {
  const { data: run, error: runError } = await supabase
    .from("research_runs")
    .insert({ status: "running", triggered_by: userId })
    .select("id")
    .single()

  if (runError || !run) throw new Error("Could not start a research run")

  const errors: string[] = []
  let sourcesScanned = 0
  let itemsDiscovered = 0
  let itemsAnalyzed = 0
  let itemsRejected = 0
  let duplicatesFound = 0
  let pendingReviewCount = 0
  let totalInputTokens = 0
  let totalOutputTokens = 0
  let totalCost = 0

  try {
    const { data: sources } = await supabase
      .from("sources")
      .select("id, name, url, type, trust_score")
      .eq("enabled", true)
      .in("type", ["rss", "web"])
      // Whichever has waited longest goes first, so every source gets its turn.
      .order("last_scanned_at", { ascending: true, nullsFirst: true })
      .order("trust_score", { ascending: false })
      .limit(config.maxSources)

    const { data: categories } = await supabase.from("categories").select("id, name")
    const categoryByName = new Map((categories ?? []).map((c) => [c.name.toLowerCase(), c.id]))
    const categoryNameList = (categories ?? []).map((c) => c.name).join(", ")

    const provider = getAIProvider("anthropic")

    for (const source of sources ?? []) {
      sourcesScanned += 1

      let items
      try {
        items =
          source.type === "web" ? [await fetchPageItem(source.url)] : await fetchFeedItems(source.url, config.maxItemsPerSource)
      } catch (err) {
        const message = err instanceof Error ? err.message : "unknown error"
        errors.push(`Failed to fetch ${source.name}: ${message}`)
        // Counts as a turn, or a broken source would be first in line every time.
        await supabase
          .from("sources")
          .update({ last_scanned_at: new Date().toISOString(), last_error: message.slice(0, 300) })
          .eq("id", source.id)
        continue
      }

      itemsDiscovered += items.length

      for (const item of items) {
        const rawContent = `${item.title}\n\n${item.content}`
        const contentHash = hashContent(rawContent)

        // Dedup memory: never re-analyze content we've already processed in a past run.
        const { data: alreadyProcessed } = await supabase
          .from("processed_content")
          .select("id")
          .eq("source_url", item.link)
          .eq("content_hash", contentHash)
          .maybeSingle()

        if (alreadyProcessed) continue

        await supabase.from("processed_content").insert({
          source_url: item.link,
          content_hash: contentHash,
          publication_date: item.publicationDate || null,
          run_id: run.id,
        })

        // Security pre-filter — code-level, before this content ever reaches the LLM.
        // Checked as plain text too, so tags can't split a phrase to hide it.
        const text = htmlToText(item.content)
        const rawCheck = checkForInjection(rawContent)
        const injectionCheck = rawCheck.safe ? checkForInjection(text) : rawCheck
        if (!injectionCheck.safe) {
          await supabase.from("research_candidates").insert({
            run_id: run.id,
            title: item.title,
            prompt_text: "(rejected before analysis)",
            security_status: "rejected",
            security_notes: injectionCheck.reason,
            source_id: source.id,
            source_url: item.link,
            source_name: source.name,
            source_author: item.author,
            source_publication_date: item.publicationDate || null,
            content_hash: contentHash,
            review_status: "rejected",
            recommended_action: "reject",
          })
          itemsRejected += 1
          continue
        }

        itemsAnalyzed += 1

        let analysis
        try {
          const result = await provider.generateStructured({
            system: SCOUT_SYSTEM_PROMPT,
            prompt: `Available categories: ${categoryNameList}\n\nSource: ${source.name}\nTitle: ${item.title}\n\nContent:\n${text.slice(0, 6000)}`,
            schema: CandidateAnalysisSchema,
            schemaName: "candidate_analysis",
            maxTokens: MAX_ANALYSIS_TOKENS,
          })
          analysis = result.data
          totalInputTokens += result.inputTokens
          totalOutputTokens += result.outputTokens
          totalCost += await logAiUsage({
            userId,
            feature: "prompt_scout",
            provider: result.provider,
            model: result.model,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            latencyMs: result.latencyMs,
            researchRunId: run.id,
          })
        } catch (err) {
          errors.push(`Analysis failed for "${item.title}": ${err instanceof Error ? err.message : "unknown error"}`)
          itemsRejected += 1
          continue
        }

        // An article can explain a technique without being worth a whole prompt.
        try {
          await saveTechniques(supabase, {
            techniques: analysis.techniques,
            runId: run.id,
            source,
            sourceUrl: item.link,
          })
        } catch (err) {
          console.error("saveTechniques failed", err)
          errors.push(`Couldn't save techniques from "${item.title}"`)
        }

        if (!analysis.isUseful) {
          await supabase.from("research_candidates").insert({
            run_id: run.id,
            title: analysis.title || item.title,
            prompt_text: "(not useful — no adaptation generated)",
            security_status: "passed",
            source_id: source.id,
            source_url: item.link,
            source_name: source.name,
            source_author: item.author,
            source_publication_date: item.publicationDate || null,
            content_hash: contentHash,
            review_status: "rejected",
            reviewer_notes: analysis.rejectionReason,
            recommended_action: "reject",
          })
          itemsRejected += 1
          continue
        }

        const quality = overallScore(analysis.scores)
        if (quality < config.minQualityScore) {
          await supabase.from("research_candidates").insert({
            run_id: run.id,
            title: analysis.title,
            description: analysis.description,
            prompt_text: analysis.promptText,
            quality_score: quality,
            clarity_score: analysis.scores.clarity,
            specificity_score: analysis.scores.specificity,
            context_score: analysis.scores.context,
            structure_score: analysis.scores.structure,
            reusability_score: analysis.scores.reusability,
            originality_score: analysis.scores.originality,
            practical_value_score: analysis.scores.practicalValue,
            security_status: "passed",
            source_id: source.id,
            source_url: item.link,
            source_name: source.name,
            source_author: item.author,
            source_publication_date: item.publicationDate || null,
            content_hash: contentHash,
            review_status: "rejected",
            reviewer_notes: `Below minimum quality score (${quality} < ${config.minQualityScore})`,
            recommended_action: "reject",
          })
          itemsRejected += 1
          continue
        }

        // Duplicate check against the user's existing library via pgvector (reuses Phase 3).
        let duplicateProbability: number | null = null
        let duplicateOfPromptId: string | null = null
        try {
          const embedding = await generateEmbedding(`${analysis.title}\n\n${analysis.description}\n\n${analysis.promptText}`)
          const { data: matches } = await supabase.rpc("match_prompts", {
            query_embedding: embedding,
            match_user_id: userId,
            match_count: 1,
          })
          const best = matches?.[0]
          if (best) {
            duplicateProbability = Math.round(best.similarity * 100)
            duplicateOfPromptId = best.id
          }
        } catch {
          // Best-effort — if embeddings aren't configured, dedup just doesn't run for this candidate.
        }

        if (duplicateProbability !== null && duplicateProbability / 100 >= DUPLICATE_REJECT_THRESHOLD) {
          duplicatesFound += 1
          await supabase.from("research_candidates").insert({
            run_id: run.id,
            title: analysis.title,
            description: analysis.description,
            prompt_text: analysis.promptText,
            quality_score: quality,
            duplicate_probability: duplicateProbability,
            duplicate_of_prompt_id: duplicateOfPromptId,
            security_status: "passed",
            source_id: source.id,
            source_url: item.link,
            source_name: source.name,
            source_author: item.author,
            source_publication_date: item.publicationDate || null,
            content_hash: contentHash,
            review_status: "rejected",
            reviewer_notes: "Likely duplicate of an existing prompt in your library",
            recommended_action: "reject",
          })
          itemsRejected += 1
          continue
        }

        const categoryId = categoryByName.get(analysis.categoryName.toLowerCase()) ?? null
        const needsReviewForDuplicate =
          duplicateProbability !== null && duplicateProbability / 100 >= DUPLICATE_FLAG_THRESHOLD

        await supabase.from("research_candidates").insert({
          run_id: run.id,
          title: analysis.title,
          description: analysis.description,
          prompt_text: analysis.promptText,
          category_id: categoryId,
          use_case: analysis.useCase,
          tags: analysis.tags,
          quality_score: quality,
          clarity_score: analysis.scores.clarity,
          specificity_score: analysis.scores.specificity,
          context_score: analysis.scores.context,
          structure_score: analysis.scores.structure,
          reusability_score: analysis.scores.reusability,
          originality_score: analysis.scores.originality,
          practical_value_score: analysis.scores.practicalValue,
          duplicate_probability: duplicateProbability,
          duplicate_of_prompt_id: duplicateOfPromptId,
          security_status: "passed",
          is_ai_optimized: true,
          source_id: source.id,
          source_url: item.link,
          source_name: source.name,
          source_author: item.author,
          source_publication_date: item.publicationDate || null,
          content_hash: contentHash,
          review_status: "pending",
          recommended_action: needsReviewForDuplicate ? "review" : analysis.recommendedAction,
        })
        pendingReviewCount += 1
      }

      await supabase.from("sources").update({ last_scanned_at: new Date().toISOString(), last_error: null }).eq("id", source.id)

      // Write progress after every source, not just at the very end: if the
      // platform kills this invocation for running too long, that's a hard
      // kill our own try/catch can't intercept — leaving the row accurately
      // "partial" instead of stuck at "running" depends on this running
      // incrementally, not just once at the finish line.
      await supabase
        .from("research_runs")
        .update({
          status: "partial",
          sources_scanned: sourcesScanned,
          items_discovered: itemsDiscovered,
          items_analyzed: itemsAnalyzed,
          items_rejected: itemsRejected,
          duplicates_found: duplicatesFound,
          pending_review_count: pendingReviewCount,
          input_tokens: totalInputTokens,
          output_tokens: totalOutputTokens,
          ai_cost_usd: totalCost,
        })
        .eq("id", run.id)
    }

    await supabase
      .from("research_runs")
      .update({
        status: errors.length > 0 ? "partial" : "completed",
        ended_at: new Date().toISOString(),
        sources_scanned: sourcesScanned,
        items_discovered: itemsDiscovered,
        items_analyzed: itemsAnalyzed,
        items_rejected: itemsRejected,
        duplicates_found: duplicatesFound,
        pending_review_count: pendingReviewCount,
        input_tokens: totalInputTokens,
        output_tokens: totalOutputTokens,
        ai_cost_usd: totalCost,
        errors,
      })
      .eq("id", run.id)

    // Best-effort: Sheets/Drive sync must never fail the parent run
    // (docs/GOOGLE_INTEGRATION.md §6). syncRunToGoogle records
    // sheets_sync_status/drive_report_status and errors internally.
    try {
      await syncRunToGoogle(supabase, userId, run.id)
    } catch (err) {
      console.error("syncRunToGoogle: unexpected error", err)
    }

    return { runId: run.id }
  } catch (err) {
    await supabase
      .from("research_runs")
      .update({
        status: "failed",
        ended_at: new Date().toISOString(),
        sources_scanned: sourcesScanned,
        items_discovered: itemsDiscovered,
        items_analyzed: itemsAnalyzed,
        items_rejected: itemsRejected,
        duplicates_found: duplicatesFound,
        pending_review_count: pendingReviewCount,
        input_tokens: totalInputTokens,
        output_tokens: totalOutputTokens,
        ai_cost_usd: totalCost,
        errors: [...errors, err instanceof Error ? err.message : "Unknown error"],
      })
      .eq("id", run.id)
    throw err
  }
}
