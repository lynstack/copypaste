export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  copypaste: {
    Tables: {
      clip_files: {
        Row: {
          clip_id: string;
          confirm_by: string;
          created_at: string;
          expires_at: string | null;
          id: string;
          mime: string;
          name: string;
          size: number;
          storage_path: string;
          uploaded: boolean;
        };
        ComputedFields: never;
        Insert: {
          clip_id: string;
          confirm_by: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          mime: string;
          name: string;
          size: number;
          storage_path: string;
          uploaded?: boolean;
        };
        Update: {
          clip_id?: string;
          confirm_by?: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          mime?: string;
          name?: string;
          size?: number;
          storage_path?: string;
          uploaded?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "clip_files_clip_id_fkey";
            columns: ["clip_id"];
            referencedRelation: "clips";
            referencedColumns: ["id"];
          },
        ];
      };
      clip_requests: {
        Row: {
          answer: Json | null;
          clip_id: string;
          expires_at: string;
          idempotency_key: string;
          version: number | null;
        };
        ComputedFields: never;
        Insert: {
          answer?: Json | null;
          clip_id: string;
          expires_at: string;
          idempotency_key: string;
          version?: number | null;
        };
        Update: {
          answer?: Json | null;
          clip_id?: string;
          expires_at?: string;
          idempotency_key?: string;
          version?: number | null;
        };
        Relationships: [];
      };
      clip_updates: {
        Row: {
          clip_id: string;
          crdt_update: string;
          seq: number;
        };
        ComputedFields: never;
        Insert: {
          clip_id: string;
          crdt_update: string;
          seq: number;
        };
        Update: {
          clip_id?: string;
          crdt_update?: string;
          seq?: number;
        };
        Relationships: [
          {
            foreignKeyName: "clip_updates_clip_id_fkey";
            columns: ["clip_id"];
            referencedRelation: "clips";
            referencedColumns: ["id"];
          },
        ];
      };
      clips: {
        Row: {
          burn_after_read: boolean;
          burn_version: number;
          content: string;
          crdt_snapshot: string | null;
          crdt_state: string | null;
          created_at: string;
          encrypted: boolean;
          expires_at: string;
          expiry_version: number;
          id: string;
          kdf_iterations: number | null;
          kept_days: number | null;
          kept_while_used: boolean;
          key_check: string | null;
          key_kind: string | null;
          last_save_id: string | null;
          owner_token_hash: string;
          salt: string | null;
          slug: string;
          snapshot_version: number;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          burn_after_read?: boolean;
          burn_version?: number;
          content?: string;
          crdt_snapshot?: string | null;
          crdt_state?: string | null;
          created_at?: string;
          encrypted?: boolean;
          expires_at: string;
          expiry_version?: number;
          id?: string;
          kdf_iterations?: number | null;
          kept_days?: number | null;
          kept_while_used?: boolean;
          key_check?: string | null;
          key_kind?: string | null;
          last_save_id?: string | null;
          owner_token_hash: string;
          salt?: string | null;
          slug: string;
          snapshot_version?: number;
          updated_at?: string;
          version?: number;
        };
        Update: {
          burn_after_read?: boolean;
          burn_version?: number;
          content?: string;
          crdt_snapshot?: string | null;
          crdt_state?: string | null;
          created_at?: string;
          encrypted?: boolean;
          expires_at?: string;
          expiry_version?: number;
          id?: string;
          kdf_iterations?: number | null;
          kept_days?: number | null;
          kept_while_used?: boolean;
          key_check?: string | null;
          key_kind?: string | null;
          last_save_id?: string | null;
          owner_token_hash?: string;
          salt?: string | null;
          slug?: string;
          snapshot_version?: number;
          updated_at?: string;
          version?: number;
        };
        Relationships: [];
      };
      storage_gc: {
        Row: {
          claimed_at: string | null;
          delete_after: string;
          size: number;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          claimed_at?: string | null;
          delete_after?: string;
          size?: number;
          storage_path: string;
        };
        Update: {
          claimed_at?: string | null;
          delete_after?: string;
          size?: number;
          storage_path?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      append_clip_update_as_authorized: {
        Args: {
          p_after: number;
          p_beside?: string;
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_max_bytes: number;
          p_max_updates: number;
          p_salt: string;
          p_save_id?: string;
          p_update: string;
        };
        Returns: Json;
      };
      begin_clip_file_copy_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_copy_path: string;
          p_copy_window: string;
          p_file_id: string;
        };
        Returns: string;
      };
      burn_clip: {
        Args: {
          p_clip_id: string;
          p_delete_after: string;
          p_expect_salt: string;
          p_idempotency_key?: string;
        };
        Returns: Json;
      };
      claim_due_storage_objects: {
        Args: { p_limit: number };
        Returns: string[];
      };
      clip_change_columns: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      clip_file_is_live: {
        Args: {
          p_confirm_by: string;
          p_expires_at: string;
          p_uploaded: boolean;
        };
        Returns: boolean;
      };
      clip_files_of: { Args: { p_clip_id: string }; Returns: Json };
      clip_is_live: { Args: { p_expires_at: string }; Returns: boolean };
      clip_updates_of: { Args: { p_clip_id: string }; Returns: Json };
      clip_without_text: { Args: { p_clip_id: string }; Returns: Json };
      confirm_clip_file_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_file_days: number;
          p_file_id: string;
          p_size: number;
          p_storage_path: string;
        };
        Returns: Json;
      };
      count_due_storage_objects: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      create_clip: {
        Args: {
          p_burn_after_read: boolean;
          p_content: string;
          p_crdt_snapshot: string;
          p_crdt_state: string;
          p_encrypted: boolean;
          p_expires_at: string;
          p_idempotency_key?: string;
          p_kdf_iterations: number;
          p_kept_days?: number;
          p_key_check: string;
          p_key_kind: string;
          p_last_save_id: string;
          p_owner_token_hash: string;
          p_salt: string;
          p_slug: string;
        };
        Returns: Json;
      };
      database_size_bytes: { Args: Record<PropertyKey, never>; Returns: number };
      delete_clip: {
        Args: { p_clip_id: string; p_delete_after?: string };
        Returns: boolean;
      };
      delete_clip_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_delete_after: string;
          p_idempotency_key?: string;
        };
        Returns: string;
      };
      delete_expired_clip: { Args: { p_clip_id: string }; Returns: boolean };
      file_storage_bytes: { Args: Record<PropertyKey, never>; Returns: number };
      find_and_renew_clip: {
        Args: { p_created_at?: string; p_slug: string; p_version?: number };
        Returns: Json;
      };
      find_applied_request: { Args: { p_key: string }; Returns: Json };
      find_clip_catch_up: { Args: { p_clip_id: string }; Returns: Json };
      find_clip_without_text: { Args: { p_slug: string }; Returns: Json };
      forget_storage_objects: { Args: { p_paths: string[] }; Returns: number };
      is_copy_path_of: {
        Args: { p_copy_path: string; p_storage_path: string };
        Returns: boolean;
      };
      kept_while_used_renew_below: {
        Args: { p_kept_days: number };
        Returns: string;
      };
      lock_live_clip: { Args: { p_clip_id: string }; Returns: boolean };
      postpone_storage_objects: {
        Args: { p_delay_seconds: number; p_paths: string[] };
        Returns: number;
      };
      reclaim_expired: { Args: { p_limit?: number }; Returns: number };
      record_clip_request: {
        Args: {
          p_answer?: Json;
          p_clip_id: string;
          p_expires_at?: string;
          p_key: string;
          p_version: number;
        };
        Returns: undefined;
      };
      register_clip_file_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_confirm_by: string;
          p_file_id: string;
          p_idempotency_key?: string;
          p_link_window: string;
          p_max_files: number;
          p_max_stored_bytes: number;
          p_mime: string;
          p_name: string;
          p_salt: string;
          p_size: number;
          p_storage_path: string;
          p_upload_path: string;
          p_upload_window: string;
        };
        Returns: string;
      };
      remove_clip_file_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_file_id: string;
        };
        Returns: Json;
      };
      remove_pending_clip_file_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_file_id: string;
        };
        Returns: string;
      };
      update_clip_at_version: {
        Args: {
          p_change: Json;
          p_clip_id: string;
          p_idempotency_key?: string;
          p_version: number;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  copypaste: {
    Enums: {},
  },
} as const;
