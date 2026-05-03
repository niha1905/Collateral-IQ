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
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          application_id: string | null
          created_at: string
          details: Json | null
          id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          application_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          application_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "loan_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      comparables: {
        Row: {
          age_years: number | null
          city: string
          created_at: string
          id: string
          latitude: number | null
          listing_kind: string
          locality: string | null
          longitude: number | null
          pincode: string
          poi_score: number | null
          price: number
          price_per_sqft: number | null
          property_type: string
          size_sqft: number
          source: string | null
        }
        Insert: {
          age_years?: number | null
          city: string
          created_at?: string
          id?: string
          latitude?: number | null
          listing_kind: string
          locality?: string | null
          longitude?: number | null
          pincode: string
          poi_score?: number | null
          price: number
          price_per_sqft?: number | null
          property_type: string
          size_sqft: number
          source?: string | null
        }
        Update: {
          age_years?: number | null
          city?: string
          created_at?: string
          id?: string
          latitude?: number | null
          listing_kind?: string
          locality?: string | null
          longitude?: number | null
          pincode?: string
          poi_score?: number | null
          price?: number
          price_per_sqft?: number | null
          property_type?: string
          size_sqft?: number
          source?: string | null
        }
        Relationships: []
      }
      loan_applications: {
        Row: {
          applicant_id: string
          applicant_name: string
          approved_amount: number | null
          circle_rate_per_sqft: number | null
          comp_count: number | null
          confidence_score: number | null
          created_at: string
          decision_rationale: string | null
          distress_value: number | null
          emi: number | null
          id: string
          interest_rate: number | null
          latitude: number | null
          legal_docs_paths: string[] | null
          legal_docs_url: string | null
          legal_risk_flag: boolean | null
          longitude: number | null
          ltv_ratio: number | null
          manual_value_override: number | null
          market_value: number | null
          monthly_income: number
          monthly_rental: number | null
          pan: string | null
          property_address: string
          property_age_years: number
          property_city: string
          property_pincode: string
          property_size_sqft: number
          property_type: string
          requested_amount: number
          resale_potential_index: number | null
          status: string
          tenure_months: number
          time_to_liquidate_days: number | null
          underwriter_notes: string | null
          updated_at: string
        }
        Insert: {
          applicant_id: string
          applicant_name: string
          approved_amount?: number | null
          circle_rate_per_sqft?: number | null
          comp_count?: number | null
          confidence_score?: number | null
          created_at?: string
          decision_rationale?: string | null
          distress_value?: number | null
          emi?: number | null
          id?: string
          interest_rate?: number | null
          latitude?: number | null
          legal_docs_paths?: string[] | null
          legal_docs_url?: string | null
          legal_risk_flag?: boolean | null
          longitude?: number | null
          ltv_ratio?: number | null
          manual_value_override?: number | null
          market_value?: number | null
          monthly_income: number
          monthly_rental?: number | null
          pan?: string | null
          property_address: string
          property_age_years?: number
          property_city: string
          property_pincode: string
          property_size_sqft: number
          property_type: string
          requested_amount: number
          resale_potential_index?: number | null
          status?: string
          tenure_months?: number
          time_to_liquidate_days?: number | null
          underwriter_notes?: string | null
          updated_at?: string
        }
        Update: {
          applicant_id?: string
          applicant_name?: string
          approved_amount?: number | null
          circle_rate_per_sqft?: number | null
          comp_count?: number | null
          confidence_score?: number | null
          created_at?: string
          decision_rationale?: string | null
          distress_value?: number | null
          emi?: number | null
          id?: string
          interest_rate?: number | null
          latitude?: number | null
          legal_docs_paths?: string[] | null
          legal_docs_url?: string | null
          legal_risk_flag?: boolean | null
          longitude?: number | null
          ltv_ratio?: number | null
          manual_value_override?: number | null
          market_value?: number | null
          monthly_income?: number
          monthly_rental?: number | null
          pan?: string | null
          property_address?: string
          property_age_years?: number
          property_city?: string
          property_pincode?: string
          property_size_sqft?: number
          property_type?: string
          requested_amount?: number
          resale_potential_index?: number | null
          status?: string
          tenure_months?: number
          time_to_liquidate_days?: number | null
          underwriter_notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
        }
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      valuation_history: {
        Row: {
          application_id: string
          comp_count: number | null
          confidence_score: number | null
          created_at: string
          distress_value: number | null
          id: string
          ltv_ratio: number | null
          market_value: number | null
          notes: string | null
          resale_potential_index: number | null
          run_id: string | null
          source: string
          time_to_liquidate_days: number | null
        }
        Insert: {
          application_id: string
          comp_count?: number | null
          confidence_score?: number | null
          created_at?: string
          distress_value?: number | null
          id?: string
          ltv_ratio?: number | null
          market_value?: number | null
          notes?: string | null
          resale_potential_index?: number | null
          run_id?: string | null
          source?: string
          time_to_liquidate_days?: number | null
        }
        Update: {
          application_id?: string
          comp_count?: number | null
          confidence_score?: number | null
          created_at?: string
          distress_value?: number | null
          id?: string
          ltv_ratio?: number | null
          market_value?: number | null
          notes?: string | null
          resale_potential_index?: number | null
          run_id?: string | null
          source?: string
          time_to_liquidate_days?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "valuation_history_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "loan_applications"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_admin_if_first: { Args: never; Returns: boolean }
      has_any_role: {
        Args: {
          _roles: Database["public"]["Enums"]["app_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "customer" | "dsa" | "underwriter" | "admin"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["customer", "dsa", "underwriter", "admin"],
    },
  },
} as const
