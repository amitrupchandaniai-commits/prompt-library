export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      ai_runs: {
        Row: {
          counts_toward_user: boolean
          created_at: string
          feature: string
          finished_at: string | null
          id: string
          reserved_usd: number
          user_id: string
        }
        Insert: {
          counts_toward_user: boolean
          created_at?: string
          feature: string
          finished_at?: string | null
          id?: string
          reserved_usd: number
          user_id: string
        }
        Update: {
          counts_toward_user?: boolean
          created_at?: string
          feature?: string
          finished_at?: string | null
          id?: string
          reserved_usd?: number
          user_id?: string
        }
        Relationships: []
      }
      ai_usage_log: {
        Row: {
          cost_usd: number
          created_at: string
          error: string | null
          feature: string
          id: string
          input_tokens: number
          latency_ms: number
          model: string
          output_tokens: number
          prompt_id: string | null
          provider: string
          research_run_id: string | null
          user_id: string | null
        }
        Insert: {
          cost_usd?: number
          created_at?: string
          error?: string | null
          feature: string
          id?: string
          input_tokens?: number
          latency_ms?: number
          model: string
          output_tokens?: number
          prompt_id?: string | null
          provider: string
          research_run_id?: string | null
          user_id?: string | null
        }
        Update: {
          cost_usd?: number
          created_at?: string
          error?: string | null
          feature?: string
          id?: string
          input_tokens?: number
          latency_ms?: number
          model?: string
          output_tokens?: number
          prompt_id?: string | null
          provider?: string
          research_run_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_log_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      api_rate_limits: {
        Row: {
          requests: number
          user_id: string
          window_start: string
        }
        Insert: {
          requests: number
          user_id: string
          window_start: string
        }
        Update: {
          requests?: number
          user_id?: string
          window_start?: string
        }
        Relationships: []
      }
      api_tokens: {
        Row: {
          created_at: string
          hint: string
          id: string
          last_used_at: string | null
          name: string
          token_hash: string
          user_id: string
        }
        Insert: {
          created_at?: string
          hint: string
          id?: string
          last_used_at?: string | null
          name: string
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          hint?: string
          id?: string
          last_used_at?: string | null
          name?: string
          token_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          created_at: string
          id: string
          new_value: Json | null
          object_id: string | null
          object_type: string
          previous_value: Json | null
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: string
          new_value?: Json | null
          object_id?: string | null
          object_type: string
          previous_value?: Json | null
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          new_value?: Json | null
          object_id?: string | null
          object_type?: string
          previous_value?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          slug: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          slug: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      collection_prompts: {
        Row: {
          added_at: string
          collection_id: string
          prompt_id: string
        }
        Insert: {
          added_at?: string
          collection_id: string
          prompt_id: string
        }
        Update: {
          added_at?: string
          collection_id?: string
          prompt_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_prompts_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_prompts_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      collections: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      entitlements: {
        Row: {
          created_at: string
          edition: string
          expires_at: string | null
          id: string
          pack_id: string | null
          purchase_id: string | null
          source: string
          stripe_subscription_id: string | null
          unlock_code_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          edition?: string
          expires_at?: string | null
          id?: string
          pack_id?: string | null
          purchase_id?: string | null
          source: string
          stripe_subscription_id?: string | null
          unlock_code_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          edition?: string
          expires_at?: string | null
          id?: string
          pack_id?: string | null
          purchase_id?: string | null
          source?: string
          stripe_subscription_id?: string | null
          unlock_code_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entitlements_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "packs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entitlements_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: true
            referencedRelation: "pack_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entitlements_stripe_subscription_id_fkey"
            columns: ["stripe_subscription_id"]
            isOneToOne: true
            referencedRelation: "subscriptions"
            referencedColumns: ["stripe_subscription_id"]
          },
          {
            foreignKeyName: "entitlements_unlock_code_id_fkey"
            columns: ["unlock_code_id"]
            isOneToOne: true
            referencedRelation: "unlock_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      favorites: {
        Row: {
          created_at: string
          prompt_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          prompt_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          prompt_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      gallery_prompts: {
        Row: {
          category_id: string
          created_at: string
          description: string | null
          difficulty: string | null
          example_input: string | null
          example_output: string | null
          id: string
          instructions: string | null
          notes: string | null
          prompt_text: string
          tags: string[]
          test_score: number | null
          title: string
          use_case: string | null
        }
        Insert: {
          category_id: string
          created_at?: string
          description?: string | null
          difficulty?: string | null
          example_input?: string | null
          example_output?: string | null
          id?: string
          instructions?: string | null
          notes?: string | null
          prompt_text: string
          tags?: string[]
          test_score?: number | null
          title: string
          use_case?: string | null
        }
        Update: {
          category_id?: string
          created_at?: string
          description?: string | null
          difficulty?: string | null
          example_input?: string | null
          example_output?: string | null
          id?: string
          instructions?: string | null
          notes?: string | null
          prompt_text?: string
          tags?: string[]
          test_score?: number | null
          title?: string
          use_case?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gallery_prompts_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      gallery_prompts_backup: {
        Row: {
          backed_up_at: string
          gallery_prompt_id: string
          original: Json
        }
        Insert: {
          backed_up_at?: string
          gallery_prompt_id: string
          original: Json
        }
        Update: {
          backed_up_at?: string
          gallery_prompt_id?: string
          original?: Json
        }
        Relationships: []
      }
      google_integrations: {
        Row: {
          access_token_encrypted: string
          connected_at: string
          drive_root_folder_id: string | null
          drive_subfolder_ids: Json
          id: string
          refresh_token_encrypted: string
          scopes: string[]
          sheets_review_sync_enabled: boolean
          spreadsheet_id: string | null
          token_expiry: string
          updated_at: string
          user_id: string
        }
        Insert: {
          access_token_encrypted: string
          connected_at?: string
          drive_root_folder_id?: string | null
          drive_subfolder_ids?: Json
          id?: string
          refresh_token_encrypted: string
          scopes?: string[]
          sheets_review_sync_enabled?: boolean
          spreadsheet_id?: string | null
          token_expiry: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token_encrypted?: string
          connected_at?: string
          drive_root_folder_id?: string | null
          drive_subfolder_ids?: Json
          id?: string
          refresh_token_encrypted?: string
          scopes?: string[]
          sheets_review_sync_enabled?: boolean
          spreadsheet_id?: string | null
          token_expiry?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pack_prompts: {
        Row: {
          best_model: string | null
          created_at: string
          example_input: string | null
          example_output: string | null
          framework: string | null
          haiku_score: number | null
          id: string
          is_free_sample: boolean
          pack_id: string
          position: number
          prompt_text: string
          purpose: string | null
          section: string
          sonnet_score: number | null
          test_runs: number | null
          test_score: number | null
          tip: string | null
          title: string
          updated_at: string
        }
        Insert: {
          best_model?: string | null
          created_at?: string
          example_input?: string | null
          example_output?: string | null
          framework?: string | null
          haiku_score?: number | null
          id?: string
          is_free_sample?: boolean
          pack_id: string
          position?: number
          prompt_text: string
          purpose?: string | null
          section?: string
          sonnet_score?: number | null
          test_runs?: number | null
          test_score?: number | null
          tip?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          best_model?: string | null
          created_at?: string
          example_input?: string | null
          example_output?: string | null
          framework?: string | null
          haiku_score?: number | null
          id?: string
          is_free_sample?: boolean
          pack_id?: string
          position?: number
          prompt_text?: string
          purpose?: string | null
          section?: string
          sonnet_score?: number | null
          test_runs?: number | null
          test_score?: number | null
          tip?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pack_prompts_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "packs"
            referencedColumns: ["id"]
          },
        ]
      }
      pack_purchases: {
        Row: {
          amount_cents: number
          credit_subscription_id: string | null
          credit_used_at: string | null
          currency: string
          edition: string
          id: string
          livemode: boolean
          pack_id: string
          purchased_at: string
          status: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string | null
          user_id: string
        }
        Insert: {
          amount_cents: number
          credit_subscription_id?: string | null
          credit_used_at?: string | null
          currency: string
          edition: string
          id?: string
          livemode: boolean
          pack_id: string
          purchased_at?: string
          status?: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id?: string | null
          user_id: string
        }
        Update: {
          amount_cents?: number
          credit_subscription_id?: string | null
          credit_used_at?: string | null
          currency?: string
          edition?: string
          id?: string
          livemode?: boolean
          pack_id?: string
          purchased_at?: string
          status?: string
          stripe_checkout_session_id?: string
          stripe_payment_intent_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pack_purchases_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "packs"
            referencedColumns: ["id"]
          },
        ]
      }
      packs: {
        Row: {
          core_price_cents: number
          created_at: string
          description: string | null
          id: string
          is_published: boolean
          kit_price_cents: number | null
          name: string
          slug: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          core_price_cents?: number
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          kit_price_cents?: number | null
          name: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          core_price_cents?: number
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          kit_price_cents?: number | null
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      processed_content: {
        Row: {
          content_hash: string
          id: string
          processed_at: string
          publication_date: string | null
          run_id: string | null
          source_url: string
        }
        Insert: {
          content_hash: string
          id?: string
          processed_at?: string
          publication_date?: string | null
          run_id?: string | null
          source_url: string
        }
        Update: {
          content_hash?: string
          id?: string
          processed_at?: string
          publication_date?: string | null
          run_id?: string | null
          source_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "processed_content_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "research_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          is_admin: boolean
          personalization_enabled: boolean
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          is_admin?: boolean
          personalization_enabled?: boolean
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          is_admin?: boolean
          personalization_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      prompt_tags: {
        Row: {
          prompt_id: string
          tag_id: string
        }
        Insert: {
          prompt_id: string
          tag_id: string
        }
        Update: {
          prompt_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prompt_tags_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_chain_steps: {
        Row: {
          chain_id: string
          id: string
          input_variable: string | null
          position: number
          prompt_id: string | null
        }
        Insert: {
          chain_id: string
          id?: string
          input_variable?: string | null
          position: number
          prompt_id?: string | null
        }
        Update: {
          chain_id?: string
          id?: string
          input_variable?: string | null
          position?: number
          prompt_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prompt_chain_steps_chain_id_fkey"
            columns: ["chain_id"]
            isOneToOne: false
            referencedRelation: "prompt_chains"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_chain_steps_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_chain_test_cases: {
        Row: {
          banned_content: string[]
          chain_id: string
          created_at: string
          expected_points: string[]
          format_rules: string[]
          id: string
          input_text: string | null
          input_values: Json
          name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          banned_content?: string[]
          chain_id: string
          created_at?: string
          expected_points?: string[]
          format_rules?: string[]
          id?: string
          input_text?: string | null
          input_values?: Json
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          banned_content?: string[]
          chain_id?: string
          created_at?: string
          expected_points?: string[]
          format_rules?: string[]
          id?: string
          input_text?: string | null
          input_values?: Json
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prompt_chain_test_cases_chain_id_fkey"
            columns: ["chain_id"]
            isOneToOne: false
            referencedRelation: "prompt_chains"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_chain_test_results: {
        Row: {
          case_snapshot: Json
          cost_usd: number
          created_at: string
          error: string | null
          id: string
          latency_ms: number
          reason: string | null
          run_id: string
          score: number | null
          step_outputs: Json
          test_case_id: string | null
        }
        Insert: {
          case_snapshot: Json
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: string
          latency_ms?: number
          reason?: string | null
          run_id: string
          score?: number | null
          step_outputs?: Json
          test_case_id?: string | null
        }
        Update: {
          case_snapshot?: Json
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: string
          latency_ms?: number
          reason?: string | null
          run_id?: string
          score?: number | null
          step_outputs?: Json
          test_case_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prompt_chain_test_results_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "prompt_chain_test_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_chain_test_results_test_case_id_fkey"
            columns: ["test_case_id"]
            isOneToOne: false
            referencedRelation: "prompt_chain_test_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_chain_test_runs: {
        Row: {
          chain_id: string
          created_at: string
          grader_model: string
          id: string
          model: string
          provider: string
          steps: Json
          user_id: string
          version_number: number
        }
        Insert: {
          chain_id: string
          created_at?: string
          grader_model: string
          id?: string
          model: string
          provider: string
          steps: Json
          user_id: string
          version_number?: number
        }
        Update: {
          chain_id?: string
          created_at?: string
          grader_model?: string
          id?: string
          model?: string
          provider?: string
          steps?: Json
          user_id?: string
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "prompt_chain_test_runs_chain_id_fkey"
            columns: ["chain_id"]
            isOneToOne: false
            referencedRelation: "prompt_chains"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_chains: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
        ]
      }
      prompt_test_cases: {
        Row: {
          banned_content: string[]
          created_at: string
          expected_points: string[]
          format_rules: string[]
          id: string
          input_text: string | null
          input_values: Json
          name: string
          prompt_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          banned_content?: string[]
          created_at?: string
          expected_points?: string[]
          format_rules?: string[]
          id?: string
          input_text?: string | null
          input_values?: Json
          name: string
          prompt_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          banned_content?: string[]
          created_at?: string
          expected_points?: string[]
          format_rules?: string[]
          id?: string
          input_text?: string | null
          input_values?: Json
          name?: string
          prompt_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prompt_test_cases_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_test_results: {
        Row: {
          case_snapshot: Json
          cost_usd: number
          created_at: string
          error: string | null
          id: string
          latency_ms: number
          output: string | null
          reason: string | null
          run_id: string
          score: number | null
          test_case_id: string | null
        }
        Insert: {
          case_snapshot: Json
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: string
          latency_ms?: number
          output?: string | null
          reason?: string | null
          run_id: string
          score?: number | null
          test_case_id?: string | null
        }
        Update: {
          case_snapshot?: Json
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: string
          latency_ms?: number
          output?: string | null
          reason?: string | null
          run_id?: string
          score?: number | null
          test_case_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prompt_test_results_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "prompt_test_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_test_results_test_case_id_fkey"
            columns: ["test_case_id"]
            isOneToOne: false
            referencedRelation: "prompt_test_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_test_runs: {
        Row: {
          created_at: string
          grader_model: string
          id: string
          model: string
          prompt_id: string
          prompt_version_id: string
          provider: string
          user_id: string
          version_number: number
        }
        Insert: {
          created_at?: string
          grader_model: string
          id?: string
          model: string
          prompt_id: string
          prompt_version_id: string
          provider: string
          user_id: string
          version_number: number
        }
        Update: {
          created_at?: string
          grader_model?: string
          id?: string
          model?: string
          prompt_id?: string
          prompt_version_id?: string
          provider?: string
          user_id?: string
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "prompt_test_runs_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_test_runs_prompt_version_id_fkey"
            columns: ["prompt_version_id"]
            isOneToOne: false
            referencedRelation: "prompt_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_uses: {
        Row: {
          action: string
          created_at: string
          id: string
          pack_prompt_id: string | null
          prompt_id: string | null
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: string
          pack_prompt_id?: string | null
          prompt_id?: string | null
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          pack_prompt_id?: string | null
          prompt_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prompt_uses_pack_prompt_id_fkey"
            columns: ["pack_prompt_id"]
            isOneToOne: false
            referencedRelation: "pack_prompts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_uses_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_versions: {
        Row: {
          change_source: string
          created_at: string
          created_by: string
          id: string
          prompt_id: string
          prompt_text: string
          title: string
          version_number: number
        }
        Insert: {
          change_source?: string
          created_at?: string
          created_by: string
          id?: string
          prompt_id: string
          prompt_text: string
          title: string
          version_number: number
        }
        Update: {
          change_source?: string
          created_at?: string
          created_by?: string
          id?: string
          prompt_id?: string
          prompt_text?: string
          title?: string
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "prompt_versions_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      prompt_votes: {
        Row: {
          created_at: string
          id: string
          is_current: boolean
          is_up: boolean
          pack_prompt_id: string | null
          prompt_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_current?: boolean
          is_up: boolean
          pack_prompt_id?: string | null
          prompt_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_current?: boolean
          is_up?: boolean
          pack_prompt_id?: string | null
          prompt_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prompt_votes_pack_prompt_id_fkey"
            columns: ["pack_prompt_id"]
            isOneToOne: false
            referencedRelation: "pack_prompts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_votes_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      prompts: {
        Row: {
          category_id: string | null
          clarity_score: number | null
          context_score: number | null
          created_at: string
          description: string | null
          difficulty: string | null
          discovered_at: string | null
          embedding: string | null
          example_input: string | null
          example_output: string | null
          favorite_count: number
          framework: string | null
          framework_parts: Json
          gallery_prompt_id: string | null
          google_drive_file_id: string | null
          google_sheet_row_id: string | null
          id: string
          improved_prompt: string | null
          industry: string | null
          instructions: string | null
          is_ai_discovered: boolean
          is_ai_improved: boolean
          is_archived: boolean
          is_duplicate: boolean
          is_original: boolean
          is_verified: boolean
          last_verified_at: string | null
          notes: string | null
          original_prompt: string | null
          originality_score: number | null
          practical_value_score: number | null
          prompt_text: string
          prompt_type: string | null
          quality_score: number | null
          recommended_models: string[]
          reusability_score: number | null
          slug: string
          source_author: string | null
          source_id: string | null
          source_name: string | null
          source_publication_date: string | null
          source_url: string | null
          specificity_score: number | null
          structure_score: number | null
          subcategory: string | null
          tested_models: string[]
          title: string
          updated_at: string
          usage_count: number
          use_case: string | null
          user_id: string
          user_rating: number | null
          variables: Json
          verification_status: string | null
        }
        Insert: {
          category_id?: string | null
          clarity_score?: number | null
          context_score?: number | null
          created_at?: string
          description?: string | null
          difficulty?: string | null
          discovered_at?: string | null
          embedding?: string | null
          example_input?: string | null
          example_output?: string | null
          favorite_count?: number
          framework?: string | null
          framework_parts?: Json
          gallery_prompt_id?: string | null
          google_drive_file_id?: string | null
          google_sheet_row_id?: string | null
          id?: string
          improved_prompt?: string | null
          industry?: string | null
          instructions?: string | null
          is_ai_discovered?: boolean
          is_ai_improved?: boolean
          is_archived?: boolean
          is_duplicate?: boolean
          is_original?: boolean
          is_verified?: boolean
          last_verified_at?: string | null
          notes?: string | null
          original_prompt?: string | null
          originality_score?: number | null
          practical_value_score?: number | null
          prompt_text: string
          prompt_type?: string | null
          quality_score?: number | null
          recommended_models?: string[]
          reusability_score?: number | null
          slug: string
          source_author?: string | null
          source_id?: string | null
          source_name?: string | null
          source_publication_date?: string | null
          source_url?: string | null
          specificity_score?: number | null
          structure_score?: number | null
          subcategory?: string | null
          tested_models?: string[]
          title: string
          updated_at?: string
          usage_count?: number
          use_case?: string | null
          user_id: string
          user_rating?: number | null
          variables?: Json
          verification_status?: string | null
        }
        Update: {
          category_id?: string | null
          clarity_score?: number | null
          context_score?: number | null
          created_at?: string
          description?: string | null
          difficulty?: string | null
          discovered_at?: string | null
          embedding?: string | null
          example_input?: string | null
          example_output?: string | null
          favorite_count?: number
          framework?: string | null
          framework_parts?: Json
          gallery_prompt_id?: string | null
          google_drive_file_id?: string | null
          google_sheet_row_id?: string | null
          id?: string
          improved_prompt?: string | null
          industry?: string | null
          instructions?: string | null
          is_ai_discovered?: boolean
          is_ai_improved?: boolean
          is_archived?: boolean
          is_duplicate?: boolean
          is_original?: boolean
          is_verified?: boolean
          last_verified_at?: string | null
          notes?: string | null
          original_prompt?: string | null
          originality_score?: number | null
          practical_value_score?: number | null
          prompt_text?: string
          prompt_type?: string | null
          quality_score?: number | null
          recommended_models?: string[]
          reusability_score?: number | null
          slug?: string
          source_author?: string | null
          source_id?: string | null
          source_name?: string | null
          source_publication_date?: string | null
          source_url?: string | null
          specificity_score?: number | null
          structure_score?: number | null
          subcategory?: string | null
          tested_models?: string[]
          title?: string
          updated_at?: string
          usage_count?: number
          use_case?: string | null
          user_id?: string
          user_rating?: number | null
          variables?: Json
          verification_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prompts_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompts_gallery_prompt_id_fkey"
            columns: ["gallery_prompt_id"]
            isOneToOne: false
            referencedRelation: "gallery_prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      research_candidates: {
        Row: {
          category_id: string | null
          clarity_score: number | null
          content_hash: string
          context_score: number | null
          created_at: string
          description: string | null
          duplicate_of_prompt_id: string | null
          duplicate_probability: number | null
          google_sheet_row_id: number | null
          id: string
          is_ai_optimized: boolean
          original_excerpt: string | null
          originality_score: number | null
          practical_value_score: number | null
          prompt_text: string
          quality_score: number | null
          recommended_action: string | null
          reusability_score: number | null
          review_status: string
          reviewer_notes: string | null
          run_id: string
          security_notes: string | null
          security_status: string
          source_author: string | null
          source_id: string | null
          source_name: string | null
          source_publication_date: string | null
          source_url: string
          specificity_score: number | null
          structure_score: number | null
          supabase_prompt_id: string | null
          tags: string[]
          title: string
          use_case: string | null
        }
        Insert: {
          category_id?: string | null
          clarity_score?: number | null
          content_hash: string
          context_score?: number | null
          created_at?: string
          description?: string | null
          duplicate_of_prompt_id?: string | null
          duplicate_probability?: number | null
          google_sheet_row_id?: number | null
          id?: string
          is_ai_optimized?: boolean
          original_excerpt?: string | null
          originality_score?: number | null
          practical_value_score?: number | null
          prompt_text: string
          quality_score?: number | null
          recommended_action?: string | null
          reusability_score?: number | null
          review_status?: string
          reviewer_notes?: string | null
          run_id: string
          security_notes?: string | null
          security_status?: string
          source_author?: string | null
          source_id?: string | null
          source_name?: string | null
          source_publication_date?: string | null
          source_url: string
          specificity_score?: number | null
          structure_score?: number | null
          supabase_prompt_id?: string | null
          tags?: string[]
          title: string
          use_case?: string | null
        }
        Update: {
          category_id?: string | null
          clarity_score?: number | null
          content_hash?: string
          context_score?: number | null
          created_at?: string
          description?: string | null
          duplicate_of_prompt_id?: string | null
          duplicate_probability?: number | null
          google_sheet_row_id?: number | null
          id?: string
          is_ai_optimized?: boolean
          original_excerpt?: string | null
          originality_score?: number | null
          practical_value_score?: number | null
          prompt_text?: string
          quality_score?: number | null
          recommended_action?: string | null
          reusability_score?: number | null
          review_status?: string
          reviewer_notes?: string | null
          run_id?: string
          security_notes?: string | null
          security_status?: string
          source_author?: string | null
          source_id?: string | null
          source_name?: string | null
          source_publication_date?: string | null
          source_url?: string
          specificity_score?: number | null
          structure_score?: number | null
          supabase_prompt_id?: string | null
          tags?: string[]
          title?: string
          use_case?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "research_candidates_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_candidates_duplicate_of_prompt_id_fkey"
            columns: ["duplicate_of_prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_candidates_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "research_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_candidates_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_candidates_supabase_prompt_id_fkey"
            columns: ["supabase_prompt_id"]
            isOneToOne: false
            referencedRelation: "prompts"
            referencedColumns: ["id"]
          },
        ]
      }
      research_runs: {
        Row: {
          ai_cost_usd: number
          created_at: string
          drive_report_error: string | null
          drive_report_file_id: string | null
          drive_report_status: string
          drive_report_uploaded_at: string | null
          duplicates_found: number
          ended_at: string | null
          errors: Json
          id: string
          input_tokens: number
          items_analyzed: number
          items_discovered: number
          items_rejected: number
          output_tokens: number
          pending_review_count: number
          published_count: number
          sheets_sync_error: string | null
          sheets_sync_status: string
          sheets_synced_at: string | null
          sources_scanned: number
          started_at: string
          status: string
          triggered_by: string | null
        }
        Insert: {
          ai_cost_usd?: number
          created_at?: string
          drive_report_error?: string | null
          drive_report_file_id?: string | null
          drive_report_status?: string
          drive_report_uploaded_at?: string | null
          duplicates_found?: number
          ended_at?: string | null
          errors?: Json
          id?: string
          input_tokens?: number
          items_analyzed?: number
          items_discovered?: number
          items_rejected?: number
          output_tokens?: number
          pending_review_count?: number
          published_count?: number
          sheets_sync_error?: string | null
          sheets_sync_status?: string
          sheets_synced_at?: string | null
          sources_scanned?: number
          started_at?: string
          status?: string
          triggered_by?: string | null
        }
        Update: {
          ai_cost_usd?: number
          created_at?: string
          drive_report_error?: string | null
          drive_report_file_id?: string | null
          drive_report_status?: string
          drive_report_uploaded_at?: string | null
          duplicates_found?: number
          ended_at?: string | null
          errors?: Json
          id?: string
          input_tokens?: number
          items_analyzed?: number
          items_discovered?: number
          items_rejected?: number
          output_tokens?: number
          pending_review_count?: number
          published_count?: number
          sheets_sync_error?: string | null
          sheets_sync_status?: string
          sheets_synced_at?: string | null
          sources_scanned?: number
          started_at?: string
          status?: string
          triggered_by?: string | null
        }
        Relationships: []
      }
      scout_techniques: {
        Row: {
          created_at: string
          description: string
          example: string
          id: string
          last_seen_at: string
          name: string
          name_key: string
          run_id: string | null
          source_id: string | null
          source_name: string | null
          source_url: string
          times_seen: number
        }
        Insert: {
          created_at?: string
          description: string
          example: string
          id?: string
          last_seen_at?: string
          name: string
          name_key: string
          run_id?: string | null
          source_id?: string | null
          source_name?: string | null
          source_url: string
          times_seen?: number
        }
        Update: {
          created_at?: string
          description?: string
          example?: string
          id?: string
          last_seen_at?: string
          name?: string
          name_key?: string
          run_id?: string | null
          source_id?: string | null
          source_name?: string | null
          source_url?: string
          times_seen?: number
        }
        Relationships: [
          {
            foreignKeyName: "scout_techniques_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "research_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scout_techniques_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      sources: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          last_error: string | null
          last_scanned_at: string | null
          name: string
          notes: string | null
          scan_frequency: string
          trust_score: number
          type: string
          url: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          last_error?: string | null
          last_scanned_at?: string | null
          name: string
          notes?: string | null
          scan_frequency?: string
          trust_score?: number
          type?: string
          url: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          last_error?: string | null
          last_scanned_at?: string | null
          name?: string
          notes?: string | null
          scan_frequency?: string
          trust_score?: number
          type?: string
          url?: string
        }
        Relationships: []
      }
      stripe_customers: {
        Row: {
          created_at: string
          livemode: boolean
          stripe_customer_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          livemode: boolean
          stripe_customer_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          livemode?: boolean
          stripe_customer_id?: string
          user_id?: string
        }
        Relationships: []
      }
      stripe_events: {
        Row: {
          id: string
          processed_at: string
          type: string
        }
        Insert: {
          id: string
          processed_at?: string
          type: string
        }
        Update: {
          id?: string
          processed_at?: string
          type?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          billing_interval: string
          cancels_at: string | null
          created_at: string
          current_period_end: string
          livemode: boolean
          status: string
          stripe_customer_id: string
          stripe_subscription_id: string
          synced_at: string
          user_id: string
        }
        Insert: {
          billing_interval: string
          cancels_at?: string | null
          created_at?: string
          current_period_end: string
          livemode: boolean
          status: string
          stripe_customer_id: string
          stripe_subscription_id: string
          synced_at: string
          user_id: string
        }
        Update: {
          billing_interval?: string
          cancels_at?: string | null
          created_at?: string
          current_period_end?: string
          livemode?: boolean
          status?: string
          stripe_customer_id?: string
          stripe_subscription_id?: string
          synced_at?: string
          user_id?: string
        }
        Relationships: []
      }
      tags: {
        Row: {
          created_at: string
          id: string
          name: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      trends: {
        Row: {
          created_at: string
          id: string
          notes: string
          signal_strength: string
          trend: string
          week_start: string
        }
        Insert: {
          created_at?: string
          id?: string
          notes: string
          signal_strength: string
          trend: string
          week_start: string
        }
        Update: {
          created_at?: string
          id?: string
          notes?: string
          signal_strength?: string
          trend?: string
          week_start?: string
        }
        Relationships: []
      }
      unlock_code_batches: {
        Row: {
          channel: string
          created_at: string
          created_by: string | null
          edition: string
          id: string
          label: string
          pack_id: string
        }
        Insert: {
          channel: string
          created_at?: string
          created_by?: string | null
          edition: string
          id?: string
          label: string
          pack_id: string
        }
        Update: {
          channel?: string
          created_at?: string
          created_by?: string | null
          edition?: string
          id?: string
          label?: string
          pack_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "unlock_code_batches_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "packs"
            referencedColumns: ["id"]
          },
        ]
      }
      unlock_codes: {
        Row: {
          batch_id: string
          code_hash: string
          id: string
          redeemed_at: string | null
          redeemed_by: string | null
        }
        Insert: {
          batch_id: string
          code_hash: string
          id?: string
          redeemed_at?: string | null
          redeemed_by?: string | null
        }
        Update: {
          batch_id?: string
          code_hash?: string
          id?: string
          redeemed_at?: string | null
          redeemed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "unlock_codes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "unlock_code_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      writing_styles: {
        Row: {
          created_at: string
          profile: string
          samples: string[]
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          profile: string
          samples: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          profile?: string
          samples?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ai_usage_since: {
        Args: {
          p_since: string
          p_user_id: string
        }
        Returns: {
          runs: number
          spent_usd: number
        }[]
      }
      create_api_token: {
        Args: {
          p_hint: string
          p_name: string
          p_token_hash: string
          p_user_id: string
        }
        Returns: string | null
      }
      create_unlock_codes: {
        Args: {
          p_channel: string
          p_code_hashes: string[]
          p_created_by: string
          p_edition: string
          p_label: string
          p_pack_id: string
        }
        Returns: string
      }
      fulfil_pack_purchase: {
        Args: {
          p_amount_cents: number
          p_currency: string
          p_edition: string
          p_livemode: boolean
          p_pack_id: string
          p_payment_intent_id: string | null
          p_session_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      is_demo_user: { Args: never; Returns: boolean }
      match_prompts: {
        Args: {
          match_category_id?: string
          match_count?: number
          match_user_id: string
          query_embedding: string
        }
        Returns: {
          id: string
          similarity: number
        }[]
      }
      pack_prompt_feedback: {
        Args: { p_pack_id: string }
        Returns: {
          pack_prompt_id: string
          thumbs_down: number
          thumbs_up: number
          uses: number
        }[]
      }
      prompt_feedback: {
        Args: never
        Returns: {
          prompt_id: string
          thumbs_down: number
          thumbs_up: number
          uses: number
        }[]
      }
      record_prompt_use: {
        Args: {
          p_action: string
          p_id: string
          p_kind: string
          p_user_id: string
        }
        Returns: boolean
      }
      save_prompt_chain: {
        Args: {
          p_chain_id: string | null
          p_description: string | null
          p_name: string
          p_steps: Json
        }
        Returns: string
      }
      vote_on_prompt: {
        Args: {
          p_id: string
          p_is_up: boolean
          p_kind: string
          p_user_id: string
        }
        Returns: string | null
      }
      pack_prompt_counts: {
        Args: never
        Returns: {
          pack_id: string
          section: string
          total: number
        }[]
      }
      readable_prompts: {
        Args: {
          p_user_id: string
        }
        Returns: {
          description: string | null
          example_input: string | null
          id: string
          kind: string
          prompt_text: string
          source: string
          tip: string | null
          title: string
          updated_at: string
        }[]
      }
      search_readable_prompts: {
        Args: {
          p_limit: number
          p_query: string
          p_user_id: string
        }
        Returns: {
          description: string | null
          id: string
          kind: string
          source: string
          title: string
        }[]
      }
      use_api_token: {
        Args: {
          p_per_minute: number
          p_token_hash: string
        }
        Returns: Json
      }
      redeem_unlock_code: {
        Args: {
          p_code_hash: string
          p_user_id: string
        }
        Returns: Json
      }
      reserve_ai_run: {
        Args: {
          p_feature: string
          p_max_cost: number
          p_run_limit: number | null
          p_site_cap: number
          p_user_cap: number | null
          p_user_id: string
          p_user_since: string | null
        }
        Returns: Json
      }
      set_purchase_status: {
        Args: {
          p_payment_intent_id: string
          p_status: string
        }
        Returns: undefined
      }
      sync_subscription: {
        Args: {
          p_access_until: string
          p_billing_interval: string
          p_cancels_at: string | null
          p_current_period_end: string
          p_customer_id: string
          p_livemode: boolean
          p_status: string
          p_subscription_id: string
          p_synced_at: string
          p_user_id: string
        }
        Returns: undefined
      }
      unlock_code_batch_summary: {
        Args: never
        Returns: {
          channel: string
          created_at: string
          edition: string
          id: string
          label: string
          pack_name: string
          total: number
          used: number
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
