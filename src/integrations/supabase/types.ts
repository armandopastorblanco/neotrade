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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      annual_accounts: {
        Row: {
          currency: string
          lei: string
          read_again_at: string
          read_at: string
          url: string | null
          years: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          currency: string
          lei: string
          read_again_at: string
          read_at?: string
          url?: string | null
          years: NonNullable<Json>
        }
        Update: {
          currency?: string
          lei?: string
          read_again_at?: string
          read_at?: string
          url?: string | null
          years?: NonNullable<Json>
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          id: boolean
          sheet_template_url: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          sheet_template_url?: string | null
          updated_at?: string
        }
        Update: {
          id?: boolean
          sheet_template_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      candidates: {
        Row: {
          date: string
          exchange: string
          liquidity: number
          market: string
          name: string
          reason: string
          symbol: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          date: string
          exchange: string
          liquidity: number
          market: string
          name: string
          reason: string
          symbol: string
          user_id?: string
        }
        Update: {
          date?: string
          exchange?: string
          liquidity?: number
          market?: string
          name?: string
          reason?: string
          symbol?: string
          user_id?: string
        }
        Relationships: []
      }
      fundamental_reports: {
        Row: {
          comments: Json | null
          created_at: string
          figures: NonNullable<Json>
          figures_at: string
          global_score: number | null
          id: string
          keep_until: string
          name: string
          recommendation: Json | null
          scores: NonNullable<Json>
          sector: string | null
          source: Json | null
          symbol: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comments?: Json | null
          created_at?: string
          figures: NonNullable<Json>
          figures_at?: string
          global_score?: number | null
          id?: string
          keep_until?: string
          name: string
          recommendation?: Json | null
          scores: NonNullable<Json>
          sector?: string | null
          source?: Json | null
          symbol: string
          user_id?: string
        }
        Update: {
          comments?: Json | null
          created_at?: string
          figures?: NonNullable<Json>
          figures_at?: string
          global_score?: number | null
          id?: string
          keep_until?: string
          name?: string
          recommendation?: Json | null
          scores?: NonNullable<Json>
          sector?: string | null
          source?: Json | null
          symbol?: string
          user_id?: string
        }
        Relationships: []
      }
      import_mappings: {
        Row: {
          headers: string
          mapping: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          headers: string
          mapping: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Update: {
          headers?: string
          mapping?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      market_data: {
        Row: {
          bars: NonNullable<Json>
          bars_on: string | null
          exchange: string
          figures: Json | null
          fundamentals_at: string | null
          fundamentals_until: string | null
          industry: string | null
          market_cap: number | null
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bars?: NonNullable<Json>
          bars_on?: string | null
          exchange: string
          figures?: Json | null
          fundamentals_at?: string | null
          fundamentals_until?: string | null
          industry?: string | null
          market_cap?: number | null
          symbol: string
          updated_at?: string
        }
        Update: {
          bars?: NonNullable<Json>
          bars_on?: string | null
          exchange?: string
          figures?: Json | null
          fundamentals_at?: string | null
          fundamentals_until?: string | null
          industry?: string | null
          market_cap?: number | null
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      market_history: {
        Row: {
          close: number
          date: string
          exchange: string
          high: number
          low: number
          market: string
          symbol: string
          volume: number
        }
        ComputedFields: never
        Insert: {
          close: number
          date: string
          exchange: string
          high: number
          low: number
          market: string
          symbol: string
          volume: number
        }
        Update: {
          close?: number
          date?: string
          exchange?: string
          high?: number
          low?: number
          market?: string
          symbol?: string
          volume?: number
        }
        Relationships: []
      }
      market_ingestion: {
        Row: {
          cursor: string | null
          latest_on: string | null
          market: string
          oldest_on: string | null
          reason: string | null
          reference_at: string | null
          sessions: number
          source_report: NonNullable<Json>
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cursor?: string | null
          latest_on?: string | null
          market: string
          oldest_on?: string | null
          reason?: string | null
          reference_at?: string | null
          sessions?: number
          source_report?: NonNullable<Json>
          state?: string
          updated_at?: string
        }
        Update: {
          cursor?: string | null
          latest_on?: string | null
          market?: string
          oldest_on?: string | null
          reason?: string | null
          reference_at?: string | null
          sessions?: number
          source_report?: NonNullable<Json>
          state?: string
          updated_at?: string
        }
        Relationships: []
      }
      market_reference: {
        Row: {
          active: boolean
          checked_at: string
          exchange: string
          name: string
          symbol: string
          type: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          checked_at?: string
          exchange: string
          name: string
          symbol: string
          type: string
        }
        Update: {
          active?: boolean
          checked_at?: string
          exchange?: string
          name?: string
          symbol?: string
          type?: string
        }
        Relationships: []
      }
      market_sessions: {
        Row: {
          date: string
          market: string
        }
        ComputedFields: never
        Insert: {
          date: string
          market: string
        }
        Update: {
          date?: string
          market?: string
        }
        Relationships: []
      }
      market_splits: {
        Row: {
          execution_on: string
          id: string
          refreshed_at: string | null
          symbol: string
        }
        ComputedFields: never
        Insert: {
          execution_on: string
          id: string
          refreshed_at?: string | null
          symbol: string
        }
        Update: {
          execution_on?: string
          id?: string
          refreshed_at?: string | null
          symbol?: string
        }
        Relationships: []
      }
      opportunities: {
        Row: {
          asset_type: string
          close_reason: string | null
          closed_on: string | null
          created_at: string
          currency: string
          direction: string
          earnings_soon: boolean
          entry_price: number
          exchange: string | null
          fundamental_score: number | null
          horizon: string
          horizon_en: string | null
          horizon_es: string | null
          id: string
          is_demo: boolean
          name: string
          next_earnings_on: string | null
          on_demand: boolean
          preselected: boolean
          published_on: string
          reward_risk: number | null
          sector: string | null
          settings_version: number | null
          signal_type: string | null
          stop_price: number
          symbol: string
          target_price: number
          thesis: string
          thesis_en: string | null
          thesis_es: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          asset_type: string
          close_reason?: string | null
          closed_on?: string | null
          created_at?: string
          currency?: string
          direction: string
          earnings_soon?: boolean
          entry_price: number
          exchange?: string | null
          fundamental_score?: number | null
          horizon: string
          horizon_en?: string | null
          horizon_es?: string | null
          id?: string
          is_demo?: boolean
          name: string
          next_earnings_on?: string | null
          on_demand?: boolean
          preselected?: boolean
          published_on?: string
          reward_risk?: never
          sector?: string | null
          settings_version?: number | null
          signal_type?: string | null
          stop_price: number
          symbol: string
          target_price: number
          thesis: string
          thesis_en?: string | null
          thesis_es?: string | null
          user_id?: string | null
        }
        Update: {
          asset_type?: string
          close_reason?: string | null
          closed_on?: string | null
          created_at?: string
          currency?: string
          direction?: string
          earnings_soon?: boolean
          entry_price?: number
          exchange?: string | null
          fundamental_score?: number | null
          horizon?: string
          horizon_en?: string | null
          horizon_es?: string | null
          id?: string
          is_demo?: boolean
          name?: string
          next_earnings_on?: string | null
          on_demand?: boolean
          preselected?: boolean
          published_on?: string
          reward_risk?: never
          sector?: string | null
          settings_version?: number | null
          signal_type?: string | null
          stop_price?: number
          symbol?: string
          target_price?: number
          thesis?: string
          thesis_en?: string | null
          thesis_es?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      opportunity_statuses: {
        Row: {
          opportunity_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          opportunity_id: string
          status: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          opportunity_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_statuses_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
        ]
      }
      order_executions: {
        Row: {
          created_at: string
          movement_id: string
          ticket_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          movement_id: string
          ticket_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          movement_id?: string
          ticket_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_executions_movement_id_fkey"
            columns: ["movement_id"]
            isOneToOne: true
            referencedRelation: "portfolio_movements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_executions_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "order_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      order_tickets: {
        Row: {
          asked_at: string | null
          closed_at: string | null
          created_at: string
          currency: string
          declined_movement_ids: string[]
          direction: string
          executed_on: string | null
          executed_price: number | null
          executed_quantity: number
          id: string
          name: string
          note: string
          opportunity_id: string | null
          order_type: string
          placed_at: string | null
          price: number
          quantity: number
          sell_card_id: string | null
          status: string
          stop_placed: boolean
          stop_price: number | null
          symbol: string
          target_price: number | null
          ticker: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asked_at?: string | null
          closed_at?: string | null
          created_at?: string
          currency: string
          declined_movement_ids?: string[]
          direction: string
          executed_on?: string | null
          executed_price?: number | null
          executed_quantity?: number
          id?: string
          name: string
          note?: string
          opportunity_id?: string | null
          order_type?: string
          placed_at?: string | null
          price: number
          quantity: number
          sell_card_id?: string | null
          status?: string
          stop_placed?: boolean
          stop_price?: number | null
          symbol: string
          target_price?: number | null
          ticker: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          asked_at?: string | null
          closed_at?: string | null
          created_at?: string
          currency?: string
          declined_movement_ids?: string[]
          direction?: string
          executed_on?: string | null
          executed_price?: number | null
          executed_quantity?: number
          id?: string
          name?: string
          note?: string
          opportunity_id?: string | null
          order_type?: string
          placed_at?: string | null
          price?: number
          quantity?: number
          sell_card_id?: string | null
          status?: string
          stop_placed?: boolean
          stop_price?: number | null
          symbol?: string
          target_price?: number | null
          ticker?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_tickets_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_tickets_sell_card_id_fkey"
            columns: ["sell_card_id"]
            isOneToOne: false
            referencedRelation: "sell_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_movements: {
        Row: {
          amount: number | null
          created_at: string
          currency: string | null
          fees: number | null
          fingerprint: string
          fx_rate: number | null
          id: string
          issues: string[]
          kind: string
          note: string
          occurred_at: string | null
          price: number | null
          quantity: number | null
          raw: string
          source: string
          ticker: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          currency?: string | null
          fees?: number | null
          fingerprint: string
          fx_rate?: number | null
          id?: string
          issues?: string[]
          kind: string
          note?: string
          occurred_at?: string | null
          price?: number | null
          quantity?: number | null
          raw: string
          source?: string
          ticker?: string | null
          type: string
          user_id?: string
        }
        Update: {
          amount?: number | null
          created_at?: string
          currency?: string | null
          fees?: number | null
          fingerprint?: string
          fx_rate?: number | null
          id?: string
          issues?: string[]
          kind?: string
          note?: string
          occurred_at?: string | null
          price?: number | null
          quantity?: number | null
          raw?: string
          source?: string
          ticker?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      portfolio_positions: {
        Row: {
          average_cost: number
          cost: number
          currency: string
          last_price: number | null
          name: string | null
          opened_on: string
          quantity: number
          sector: string | null
          symbol: string | null
          ticker: string
          trailing_stop: number | null
          updated_at: string
          user_id: string
          value_eur: number | null
        }
        ComputedFields: never
        Insert: {
          average_cost: number
          cost: number
          currency: string
          last_price?: number | null
          name?: string | null
          opened_on: string
          quantity: number
          sector?: string | null
          symbol?: string | null
          ticker: string
          trailing_stop?: number | null
          updated_at?: string
          user_id?: string
          value_eur?: number | null
        }
        Update: {
          average_cost?: number
          cost?: number
          currency?: string
          last_price?: number | null
          name?: string | null
          opened_on?: string
          quantity?: number
          sector?: string | null
          symbol?: string | null
          ticker?: string
          trailing_stop?: number | null
          updated_at?: string
          user_id?: string
          value_eur?: number | null
        }
        Relationships: []
      }
      portfolio_sheets: {
        Row: {
          connected_at: string
          sheet_id: string
          tab_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          connected_at?: string
          sheet_id: string
          tab_id?: string | null
          user_id?: string
        }
        Update: {
          connected_at?: string
          sheet_id?: string
          tab_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      portfolio_snapshots: {
        Row: {
          net_deposits_eur: number
          rebuilt: boolean
          updated_at: string
          user_id: string
          value_eur: number | null
          week_on: string
        }
        ComputedFields: never
        Insert: {
          net_deposits_eur: number
          rebuilt?: boolean
          updated_at?: string
          user_id?: string
          value_eur?: number | null
          week_on: string
        }
        Update: {
          net_deposits_eur?: number
          rebuilt?: boolean
          updated_at?: string
          user_id?: string
          value_eur?: number | null
          week_on?: string
        }
        Relationships: []
      }
      portfolio_sync: {
        Row: {
          analysis: Json | null
          analysis_at: string | null
          attempted_at: string
          csv_imported_at: string | null
          error: string | null
          error_detail: string | null
          quotes_report: Json | null
          quotes_updated_at: string | null
          report: Json | null
          sales_checked_at: string | null
          sales_unread: string[]
          sheet_synced_at: string | null
          synced_at: string | null
          total_eur: number | null
          usd_closes: NonNullable<Json>
          usd_rate: number | null
          user_id: string
          valued_at: string | null
        }
        ComputedFields: never
        Insert: {
          analysis?: Json | null
          analysis_at?: string | null
          attempted_at?: string
          csv_imported_at?: string | null
          error?: string | null
          error_detail?: string | null
          quotes_report?: Json | null
          quotes_updated_at?: string | null
          report?: Json | null
          sales_checked_at?: string | null
          sales_unread?: string[]
          sheet_synced_at?: string | null
          synced_at?: string | null
          total_eur?: number | null
          usd_closes?: NonNullable<Json>
          usd_rate?: number | null
          user_id?: string
          valued_at?: string | null
        }
        Update: {
          analysis?: Json | null
          analysis_at?: string | null
          attempted_at?: string
          csv_imported_at?: string | null
          error?: string | null
          error_detail?: string | null
          quotes_report?: Json | null
          quotes_updated_at?: string | null
          report?: Json | null
          sales_checked_at?: string | null
          sales_unread?: string[]
          sheet_synced_at?: string | null
          synced_at?: string | null
          total_eur?: number | null
          usd_closes?: NonNullable<Json>
          usd_rate?: number | null
          user_id?: string
          valued_at?: string | null
        }
        Relationships: []
      }
      position_stops: {
        Row: {
          created_at: string
          currency: string
          opened_on: string
          stop_price: number
          ticker: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency: string
          opened_on: string
          stop_price: number
          ticker: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          currency?: string
          opened_on?: string
          stop_price?: number
          ticker?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      position_targets: {
        Row: {
          created_at: string
          currency: string
          opened_on: string
          target_price: number | null
          ticker: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency: string
          opened_on: string
          target_price?: number | null
          ticker: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          currency?: string
          opened_on?: string
          target_price?: number | null
          ticker?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      preselection_runs: {
        Row: {
          candidates: number
          date: string
          examined: number
          finished_at: string
          market: string
          reason: string | null
          reduced: number
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          candidates?: number
          date: string
          examined?: number
          finished_at?: string
          market: string
          reason?: string | null
          reduced?: number
          state: string
          user_id?: string
        }
        Update: {
          candidates?: number
          date?: string
          examined?: number
          finished_at?: string
          market?: string
          reason?: string | null
          reduced?: number
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      push_keys: {
        Row: {
          created_at: string
          id: boolean
          private_key: string
          public_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: boolean
          private_key: string
          public_key: string
        }
        Update: {
          created_at?: string
          id?: boolean
          private_key?: string
          public_key?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id?: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      reference_requests: {
        Row: {
          checked_at: string | null
          expected_exchange: string | null
          id: string
          name: string
          reason: string | null
          source: string
          state: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string | null
          expected_exchange?: string | null
          id?: string
          name: string
          reason?: string | null
          source: string
          state?: string
        }
        Update: {
          checked_at?: string | null
          expected_exchange?: string | null
          id?: string
          name?: string
          reason?: string | null
          source?: string
          state?: string
        }
        Relationships: []
      }
      reference_universe: {
        Row: {
          benchmark: string
          currency: string
          enabled: boolean
          exchange: string
          id: string
          last_error: string | null
          last_read_at: string | null
          name: string
          sector: string | null
          source: string | null
          symbol: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          benchmark?: string
          currency?: string
          enabled?: boolean
          exchange: string
          id?: string
          last_error?: string | null
          last_read_at?: string | null
          name: string
          sector?: string | null
          source?: string | null
          symbol: string
          verified_at: string
        }
        Update: {
          benchmark?: string
          currency?: string
          enabled?: boolean
          exchange?: string
          id?: string
          last_error?: string | null
          last_read_at?: string | null
          name?: string
          sector?: string | null
          source?: string | null
          symbol?: string
          verified_at?: string
        }
        Relationships: []
      }
      scan_settings: {
        Row: {
          atr_days: number
          atr_multiple: number
          breakout_days: number
          earnings_days: number
          id: boolean
          long_average_days: number
          min_reward_risk: number
          pullback_days: number
          pullback_percent: number
          reward_multiple: number
          short_average_days: number
          updated_at: string
          volume_days: number
          volume_threshold: number
        }
        ComputedFields: never
        Insert: {
          atr_days?: number
          atr_multiple?: number
          breakout_days?: number
          earnings_days?: number
          id?: boolean
          long_average_days?: number
          min_reward_risk?: number
          pullback_days?: number
          pullback_percent?: number
          reward_multiple?: number
          short_average_days?: number
          updated_at?: string
          volume_days?: number
          volume_threshold?: number
        }
        Update: {
          atr_days?: number
          atr_multiple?: number
          breakout_days?: number
          earnings_days?: number
          id?: boolean
          long_average_days?: number
          min_reward_risk?: number
          pullback_days?: number
          pullback_percent?: number
          reward_multiple?: number
          short_average_days?: number
          updated_at?: string
          volume_days?: number
          volume_threshold?: number
        }
        Relationships: []
      }
      sell_cards: {
        Row: {
          answer: string | null
          answered_kinds: string[]
          close: number
          close_on: string
          created_at: string
          currency: string
          gain_percent: number | null
          id: string
          name: string
          opened_on: string
          published_on: string
          signals: NonNullable<Json>
          symbol: string
          ticker: string
          updated_at: string
          user_id: string
          weight_percent: number | null
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_kinds?: string[]
          close: number
          close_on: string
          created_at?: string
          currency: string
          gain_percent?: number | null
          id?: string
          name: string
          opened_on: string
          published_on: string
          signals: NonNullable<Json>
          symbol: string
          ticker: string
          updated_at?: string
          user_id: string
          weight_percent?: number | null
        }
        Update: {
          answer?: string | null
          answered_kinds?: string[]
          close?: number
          close_on?: string
          created_at?: string
          currency?: string
          gain_percent?: number | null
          id?: string
          name?: string
          opened_on?: string
          published_on?: string
          signals?: NonNullable<Json>
          symbol?: string
          ticker?: string
          updated_at?: string
          user_id?: string
          weight_percent?: number | null
        }
        Relationships: []
      }
      settings: {
        Row: {
          analysis_extension_percent: number
          analysis_rsi_threshold: number
          atr_days: number
          atr_multiple: number
          breakout_days: number
          breakout_enabled: boolean
          calculator_capital: number
          capital: number
          created_at: string
          currency: string
          earnings_days: number
          excluded_sectors: string[]
          fundamental_grid: Json | null
          index_filter: boolean
          language: string | null
          long_average_days: number
          max_daily_alerts: number
          max_open_positions: number
          max_sector_percent: number
          min_market_cap: number
          min_reward_risk: number
          min_stars: number
          notification_channels: string[]
          notification_hour: number
          preselection_distance_percent: number
          preselection_europe: boolean
          preselection_europe_limit: number
          preselection_europe_liquidity: number
          preselection_min_price: number
          preselection_us: boolean
          preselection_us_limit: number
          preselection_us_liquidity: number
          pullback_days: number
          pullback_enabled: boolean
          pullback_percent: number
          reward_multiple: number
          risk_percent: number
          scan_asset_types: string[]
          scan_crypto: boolean
          scan_exchanges: string[]
          sell_fundamentals_enabled: boolean
          sell_gain_percent: number
          sell_min_stars: number
          sell_star_drop: number
          sell_stop_enabled: boolean
          sell_target_enabled: boolean
          sell_trend_enabled: boolean
          sell_valuation_enabled: boolean
          sell_valuation_stars: number
          sell_weight_enabled: boolean
          sell_weight_percent: number
          short_average_days: number
          trailing_atr_multiple: number
          user_id: string
          version: number
          volume_days: number
          volume_threshold: number
        }
        ComputedFields: never
        Insert: {
          analysis_extension_percent?: number
          analysis_rsi_threshold?: number
          atr_days?: number
          atr_multiple?: number
          breakout_days?: number
          breakout_enabled?: boolean
          calculator_capital?: number
          capital?: number
          created_at?: string
          currency?: string
          earnings_days?: number
          excluded_sectors?: string[]
          fundamental_grid?: Json | null
          index_filter?: boolean
          language?: string | null
          long_average_days?: number
          max_daily_alerts?: number
          max_open_positions?: number
          max_sector_percent?: number
          min_market_cap?: number
          min_reward_risk?: number
          min_stars?: number
          notification_channels?: string[]
          notification_hour?: number
          preselection_distance_percent?: number
          preselection_europe?: boolean
          preselection_europe_limit?: number
          preselection_europe_liquidity?: number
          preselection_min_price?: number
          preselection_us?: boolean
          preselection_us_limit?: number
          preselection_us_liquidity?: number
          pullback_days?: number
          pullback_enabled?: boolean
          pullback_percent?: number
          reward_multiple?: number
          risk_percent?: number
          scan_asset_types?: string[]
          scan_crypto?: boolean
          scan_exchanges?: string[]
          sell_fundamentals_enabled?: boolean
          sell_gain_percent?: number
          sell_min_stars?: number
          sell_star_drop?: number
          sell_stop_enabled?: boolean
          sell_target_enabled?: boolean
          sell_trend_enabled?: boolean
          sell_valuation_enabled?: boolean
          sell_valuation_stars?: number
          sell_weight_enabled?: boolean
          sell_weight_percent?: number
          short_average_days?: number
          trailing_atr_multiple?: number
          user_id?: string
          version?: number
          volume_days?: number
          volume_threshold?: number
        }
        Update: {
          analysis_extension_percent?: number
          analysis_rsi_threshold?: number
          atr_days?: number
          atr_multiple?: number
          breakout_days?: number
          breakout_enabled?: boolean
          calculator_capital?: number
          capital?: number
          created_at?: string
          currency?: string
          earnings_days?: number
          excluded_sectors?: string[]
          fundamental_grid?: Json | null
          index_filter?: boolean
          language?: string | null
          long_average_days?: number
          max_daily_alerts?: number
          max_open_positions?: number
          max_sector_percent?: number
          min_market_cap?: number
          min_reward_risk?: number
          min_stars?: number
          notification_channels?: string[]
          notification_hour?: number
          preselection_distance_percent?: number
          preselection_europe?: boolean
          preselection_europe_limit?: number
          preselection_europe_liquidity?: number
          preselection_min_price?: number
          preselection_us?: boolean
          preselection_us_limit?: number
          preselection_us_liquidity?: number
          pullback_days?: number
          pullback_enabled?: boolean
          pullback_percent?: number
          reward_multiple?: number
          risk_percent?: number
          scan_asset_types?: string[]
          scan_crypto?: boolean
          scan_exchanges?: string[]
          sell_fundamentals_enabled?: boolean
          sell_gain_percent?: number
          sell_min_stars?: number
          sell_star_drop?: number
          sell_stop_enabled?: boolean
          sell_target_enabled?: boolean
          sell_trend_enabled?: boolean
          sell_valuation_enabled?: boolean
          sell_valuation_stars?: number
          sell_weight_enabled?: boolean
          sell_weight_percent?: number
          short_average_days?: number
          trailing_atr_multiple?: number
          user_id?: string
          version?: number
          volume_days?: number
          volume_threshold?: number
        }
        Relationships: []
      }
      settings_history: {
        Row: {
          changed_at: string
          field: string
          id: string
          new_value: Json | null
          old_value: Json | null
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          field: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          user_id: string
          version: number
        }
        Update: {
          changed_at?: string
          field?: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      signal_alerts: {
        Row: {
          created_at: string
          exchange: string
          id: string
          name: string
          symbol: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exchange: string
          id?: string
          name: string
          symbol: string
          user_id?: string
        }
        Update: {
          created_at?: string
          exchange?: string
          id?: string
          name?: string
          symbol?: string
          user_id?: string
        }
        Relationships: []
      }
      technical_analyses: {
        Row: {
          analyzed_on: string
          comment: string | null
          created_at: string
          currency: string
          figures: NonNullable<Json>
          id: string
          language: string
          name: string
          opened_on: string
          rule: string
          settings_version: number
          symbol: string
          ticker: string
          user_id: string
          verdict: string
        }
        ComputedFields: never
        Insert: {
          analyzed_on: string
          comment?: string | null
          created_at?: string
          currency: string
          figures: NonNullable<Json>
          id?: string
          language: string
          name: string
          opened_on: string
          rule: string
          settings_version: number
          symbol: string
          ticker: string
          user_id?: string
          verdict: string
        }
        Update: {
          analyzed_on?: string
          comment?: string | null
          created_at?: string
          currency?: string
          figures?: NonNullable<Json>
          id?: string
          language?: string
          name?: string
          opened_on?: string
          rule?: string
          settings_version?: number
          symbol?: string
          ticker?: string
          user_id?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "technical_analyses_user_id_ticker_currency_fkey"
            columns: ["user_id", "ticker", "currency"]
            isOneToOne: false
            referencedRelation: "portfolio_positions"
            referencedColumns: ["user_id", "ticker", "currency"]
          },
        ]
      }
      ticker_mapping: {
        Row: {
          closes: NonNullable<Json>
          created_at: string
          currency: string
          imported_name: string | null
          isin: string | null
          last_price: number | null
          name: string | null
          priced_at: string | null
          quote_checked_at: string | null
          quote_failed: boolean
          quote_market_open: boolean | null
          sector: string | null
          symbol: string | null
          ticker: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          closes?: NonNullable<Json>
          created_at?: string
          currency: string
          imported_name?: string | null
          isin?: string | null
          last_price?: number | null
          name?: string | null
          priced_at?: string | null
          quote_checked_at?: string | null
          quote_failed?: boolean
          quote_market_open?: boolean | null
          sector?: string | null
          symbol?: string | null
          ticker: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          closes?: NonNullable<Json>
          created_at?: string
          currency?: string
          imported_name?: string | null
          isin?: string | null
          last_price?: number | null
          name?: string | null
          priced_at?: string | null
          quote_checked_at?: string | null
          quote_failed?: boolean
          quote_market_open?: boolean | null
          sector?: string | null
          symbol?: string | null
          ticker?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      trades: {
        Row: {
          closed_on: string | null
          created_at: string
          direction: string
          emotion: string
          entry_price: number
          exit_price: number | null
          id: string
          opened_on: string
          reason: string
          size: number
          stop_price: number | null
          symbol: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          closed_on?: string | null
          created_at?: string
          direction: string
          emotion: string
          entry_price: number
          exit_price?: number | null
          id?: string
          opened_on?: string
          reason: string
          size: number
          stop_price?: number | null
          symbol: string
          user_id?: string
        }
        Update: {
          closed_on?: string | null
          created_at?: string
          direction?: string
          emotion?: string
          entry_price?: number
          exit_price?: number | null
          id?: string
          opened_on?: string
          reason?: string
          size?: number
          stop_price?: number | null
          symbol?: string
          user_id?: string
        }
        Relationships: []
      }
      universe: {
        Row: {
          asset_type: string
          benchmark: string
          created_at: string
          currency: string
          exchange: string
          id: string
          last_bar_on: string | null
          last_error: string | null
          lei: string | null
          name: string
          symbol: string
          symbole_tradingview: string | null
        }
        ComputedFields: never
        Insert: {
          asset_type?: string
          benchmark: string
          created_at?: string
          currency: string
          exchange: string
          id?: string
          last_bar_on?: string | null
          last_error?: string | null
          lei?: string | null
          name: string
          symbol: string
          symbole_tradingview?: string | null
        }
        Update: {
          asset_type?: string
          benchmark?: string
          created_at?: string
          currency?: string
          exchange?: string
          id?: string
          last_bar_on?: string | null
          last_error?: string | null
          lei?: string | null
          name?: string
          symbol?: string
          symbole_tradingview?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      watchlist: {
        Row: {
          asset_type: string
          created_at: string
          id: string
          name: string | null
          symbol: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_type: string
          created_at?: string
          id?: string
          name?: string | null
          symbol: string
          user_id?: string
        }
        Update: {
          asset_type?: string
          created_at?: string
          id?: string
          name?: string | null
          symbol?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      latest_fundamental_reports: {
        Row: {
          created_at: string | null
          global_score: number | null
          id: string | null
          name: string | null
          previous_score: number | null
          symbol: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      cap_candidates: {
        Args: {
          _date: string
          _limit: number
          _market: string
          _user_id: string
        }
        Returns: number
      }
      delete_portfolio: { Args: { _user_id: string }; Returns: undefined }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      ingest_grouped_day: {
        Args: { _date: string; _rows: Json }
        Returns: number
      }
    }
    Enums: {
      app_role: "admin"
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
    Enums: {
      app_role: ["admin"],
    },
  },
} as const
