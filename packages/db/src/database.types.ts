export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  copypaste: {
    Tables: {
      address_budgets: {
        Row: {
          day: string;
          kind: string;
          spent: number;
          subject: string;
        };
        ComputedFields: never;
        Insert: {
          day: string;
          kind: string;
          spent: number;
          subject: string;
        };
        Update: {
          day?: string;
          kind?: string;
          spent?: number;
          subject?: string;
        };
        Relationships: [];
      };
      clip_entries: {
        Row: {
          clip_id: string;
          entry: string;
          key_id: string | null;
          seq: number;
        };
        ComputedFields: never;
        Insert: {
          clip_id: string;
          entry: string;
          key_id?: string | null;
          seq?: never;
        };
        Update: {
          clip_id?: string;
          entry?: string;
          key_id?: string | null;
          seq?: never;
        };
        Relationships: [
          {
            foreignKeyName: "clip_entries_clip_id_fkey";
            columns: ["clip_id"];
            referencedRelation: "clips";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clip_entries_clip_id_key_id_fkey";
            columns: ["clip_id", "key_id"];
            referencedRelation: "clips";
            referencedColumns: ["id", "key_id"];
          },
        ];
      };
      clip_files: {
        Row: {
          clip_id: string;
          confirm_by: string;
          created_at: string;
          expires_at: string | null;
          id: string;
          key_id: string | null;
          mime: string;
          name: string;
          seq: number;
          size: number;
          storage_path: string;
          uploaded: boolean;
          wrapped_key: string | null;
        };
        ComputedFields: never;
        Insert: {
          clip_id: string;
          confirm_by: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          key_id?: string | null;
          mime: string;
          name: string;
          seq?: never;
          size: number;
          storage_path: string;
          uploaded?: boolean;
          wrapped_key?: string | null;
        };
        Update: {
          clip_id?: string;
          confirm_by?: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          key_id?: string | null;
          mime?: string;
          name?: string;
          seq?: never;
          size?: number;
          storage_path?: string;
          uploaded?: boolean;
          wrapped_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "clip_files_clip_id_fkey";
            columns: ["clip_id"];
            referencedRelation: "clips";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clip_files_clip_id_key_id_fkey";
            columns: ["clip_id", "key_id"];
            referencedRelation: "clips";
            referencedColumns: ["id", "key_id"];
          },
        ];
      };
      clip_key_slots: {
        Row: {
          clip_id: string;
          created_at: string;
          kdf_iterations: number | null;
          key_id: string;
          kind: string;
          salt: string;
          sealed_secret: string | null;
          seq: number;
          slot_id: string;
          wrapped_root: string;
        };
        ComputedFields: never;
        Insert: {
          clip_id: string;
          created_at?: string;
          kdf_iterations?: number | null;
          key_id: string;
          kind: string;
          salt: string;
          sealed_secret?: string | null;
          seq?: never;
          slot_id: string;
          wrapped_root: string;
        };
        Update: {
          clip_id?: string;
          created_at?: string;
          kdf_iterations?: number | null;
          key_id?: string;
          kind?: string;
          salt?: string;
          sealed_secret?: string | null;
          seq?: never;
          slot_id?: string;
          wrapped_root?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clip_key_slots_clip_id_key_id_fkey";
            columns: ["clip_id", "key_id"];
            referencedRelation: "clips";
            referencedColumns: ["id", "key_id"];
          },
        ];
      };
      clip_links: {
        Row: {
          clip_id: string;
          created_at: string;
          entry_key_mac: string | null;
          key_id: string | null;
          kind: string;
          link_id: string;
          read_slot: string | null;
          secret: string;
          seq: number;
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          clip_id: string;
          created_at?: string;
          entry_key_mac?: string | null;
          key_id?: string | null;
          kind: string;
          link_id: string;
          read_slot?: string | null;
          secret: string;
          seq?: never;
          token_hash: string;
        };
        Update: {
          clip_id?: string;
          created_at?: string;
          entry_key_mac?: string | null;
          key_id?: string | null;
          kind?: string;
          link_id?: string;
          read_slot?: string | null;
          secret?: string;
          seq?: never;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clip_links_clip_id_fkey";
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
          kind: string;
          replays: number;
          version: number | null;
        };
        ComputedFields: never;
        Insert: {
          answer?: Json | null;
          clip_id: string;
          expires_at: string;
          idempotency_key: string;
          kind: string;
          replays?: number;
          version?: number | null;
        };
        Update: {
          answer?: Json | null;
          clip_id?: string;
          expires_at?: string;
          idempotency_key?: string;
          kind?: string;
          replays?: number;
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
          entry_private_key: string | null;
          entry_public_key: string | null;
          expires_at: string;
          expiry_version: number;
          id: string;
          kept_days: number | null;
          kept_while_used: boolean;
          key_id: string | null;
          last_save_id: string | null;
          owner_token_hash: string;
          slug: string;
          snapshot_version: number;
          updated_at: string;
          version: number;
          write_proof_hash: string | null;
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
          entry_private_key?: string | null;
          entry_public_key?: string | null;
          expires_at: string;
          expiry_version?: number;
          id?: string;
          kept_days?: number | null;
          kept_while_used?: boolean;
          key_id?: string | null;
          last_save_id?: string | null;
          owner_token_hash: string;
          slug: string;
          snapshot_version?: number;
          updated_at?: string;
          version?: number;
          write_proof_hash?: string | null;
        };
        Update: {
          burn_after_read?: boolean;
          burn_version?: number;
          content?: string;
          crdt_snapshot?: string | null;
          crdt_state?: string | null;
          created_at?: string;
          encrypted?: boolean;
          entry_private_key?: string | null;
          entry_public_key?: string | null;
          expires_at?: string;
          expiry_version?: number;
          id?: string;
          kept_days?: number | null;
          kept_while_used?: boolean;
          key_id?: string | null;
          last_save_id?: string | null;
          owner_token_hash?: string;
          slug?: string;
          snapshot_version?: number;
          updated_at?: string;
          version?: number;
          write_proof_hash?: string | null;
        };
        Relationships: [];
      };
      site_reads: {
        Row: {
          bytes: number;
          day: string;
          shard: number;
        };
        ComputedFields: never;
        Insert: {
          bytes: number;
          day: string;
          shard: number;
        };
        Update: {
          bytes?: number;
          day?: string;
          shard?: number;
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
      stored_bytes: {
        Row: {
          bytes: number;
          seq: number;
        };
        ComputedFields: never;
        Insert: {
          bytes: number;
          seq?: never;
        };
        Update: {
          bytes?: number;
          seq?: never;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      add_clip_link_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_idempotency_key?: string;
          p_key_id: string;
          p_link: Json;
          p_max_links: number;
          p_replaces?: string;
        };
        Returns: Json;
      };
      add_key_slot_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_expect_key_id: string;
          p_idempotency_key?: string;
          p_slot: Json;
        };
        Returns: Json;
      };
      add_lacking_stored_bytes: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      address_budget_subject: {
        Args: { p_address: string; p_day: string };
        Returns: string;
      };
      append_clip_update_as_authorized: {
        Args: {
          p_address?: string;
          p_address_bytes?: number;
          p_after: number;
          p_beside?: string;
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_entries_count?: number;
          p_entries_through?: number;
          p_key_id: string;
          p_max_bytes: number;
          p_max_updates: number;
          p_reads?: Json;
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
          p_key_id: string;
        };
        Returns: string;
      };
      burn_on_reveal: {
        Args: {
          p_clip_id: string;
          p_delete_after: string;
          p_expect_key_id: string;
          p_idempotency_key?: string;
          p_reads?: Json;
        };
        Returns: Json;
      };
      channel_subject_of: { Args: { p_clip_id: string }; Returns: Json };
      claim_due_storage_objects: {
        Args: { p_limit: number };
        Returns: string[];
      };
      clip_change_columns: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      clip_change_growth: {
        Args: { p_change: Json; p_clip_id: string; p_version: number };
        Returns: number;
      };
      clip_change_written: { Args: { p_change: Json }; Returns: number };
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
      clip_key_slots_of: { Args: { p_clip_id: string }; Returns: Json };
      clip_links_of: { Args: { p_clip_id: string }; Returns: Json };
      clip_meta: { Args: { p_clip_id: string }; Returns: Json };
      clip_updates_of: { Args: { p_clip_id: string }; Returns: Json };
      clip_without_text: { Args: { p_clip_id: string }; Returns: Json };
      confirm_clip_file_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_file_days: number;
          p_file_id: string;
          p_key_id: string;
          p_size: number;
          p_storage_path: string;
        };
        Returns: Json;
      };
      correct_stored_bytes: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      count_due_storage_objects: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      create_clip: {
        Args: {
          p_address?: string;
          p_address_bytes?: number;
          p_burn_after_read: boolean;
          p_content: string;
          p_crdt_snapshot: string;
          p_crdt_state: string;
          p_encrypted: boolean;
          p_entry_key?: Json;
          p_expires_at: string;
          p_idempotency_key?: string;
          p_kept_days?: number;
          p_key_id: string;
          p_key_slots: Json;
          p_last_save_id: string;
          p_max_database_bytes?: number;
          p_owner_token_hash: string;
          p_slug: string;
          p_write_proof_hash: string;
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
          p_key_id: string;
        };
        Returns: Json;
      };
      delete_expired_clip: { Args: { p_clip_id: string }; Returns: boolean };
      drop_clip_entries_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_count: number;
          p_key_id: string;
          p_through: number;
        };
        Returns: Json;
      };
      file_storage_bytes: { Args: Record<PropertyKey, never>; Returns: number };
      find_and_count_applied_request: {
        Args: { p_key: string; p_reads?: Json };
        Returns: Json;
      };
      find_and_renew_clip: {
        Args: {
          p_created_at?: string;
          p_reads?: Json;
          p_slug: string;
          p_version?: number;
          p_write_proof_hashes: string[];
        };
        Returns: Json;
      };
      find_and_renew_clip_by_link: {
        Args: {
          p_reads?: Json;
          p_renewing_kinds: string[];
          p_token_hash: string;
          p_with_text: boolean;
        };
        Returns: Json;
      };
      find_clip_catch_up: {
        Args: { p_clip_id: string; p_reads?: Json };
        Returns: Json;
      };
      find_clip_entries: {
        Args: { p_clip_id: string; p_reads?: Json };
        Returns: Json;
      };
      find_clip_without_text: {
        Args: { p_reads?: Json; p_slug: string };
        Returns: Json;
      };
      fold_stored_bytes: { Args: Record<PropertyKey, never>; Returns: number };
      forget_storage_objects: { Args: { p_paths: string[] }; Returns: number };
      insert_key_slots: {
        Args: { p_clip_id: string; p_key_id: string; p_slots: Json };
        Returns: undefined;
      };
      is_copy_path_of: {
        Args: { p_copy_path: string; p_storage_path: string };
        Returns: boolean;
      };
      kept_while_used_is_due: {
        Args: { p_expires_at: string; p_kept_days: number };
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
          p_kind: string;
          p_version: number;
        };
        Returns: undefined;
      };
      register_clip_file_as_authorized: {
        Args: {
          p_address?: string;
          p_address_bytes?: number;
          p_address_row_bytes?: number;
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_confirm_by: string;
          p_file_id: string;
          p_idempotency_key?: string;
          p_key_id: string;
          p_link_window: string;
          p_max_files: number;
          p_max_stored_bytes?: number;
          p_mime: string;
          p_name: string;
          p_size: number;
          p_storage_path: string;
          p_upload_path: string;
          p_upload_window: string;
          p_wrapped_key: string;
        };
        Returns: string;
      };
      rekey_clip_as_authorized: {
        Args: {
          p_address?: string;
          p_address_bytes?: number;
          p_address_rewrite_bytes?: number;
          p_burn_after_read: boolean;
          p_change: Json;
          p_clip_id: string;
          p_entry_key?: Json;
          p_expect_key_id: string;
          p_expect_slot_ids: string[];
          p_file_keys: Json;
          p_idempotency_key?: string;
          p_key_slots: Json;
          p_links: Json;
          p_new_key_id: string;
          p_version: number;
          p_write_proof_hash: string;
        };
        Returns: Json;
      };
      remove_clip_file_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_file_id: string;
          p_key_id: string;
        };
        Returns: Json;
      };
      remove_clip_link_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_key_id: string;
          p_link_id: string;
        };
        Returns: Json;
      };
      remove_pending_clip_file_as_authorized: {
        Args: {
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_file_id: string;
          p_key_id: string;
        };
        Returns: string;
      };
      renew_kept_while_used: { Args: { p_clip_id: string }; Returns: undefined };
      send_clip_entry_as_authorized: {
        Args: {
          p_address?: string;
          p_address_bytes?: number;
          p_burn_after_read: boolean;
          p_clip_id: string;
          p_entry: string;
          p_idempotency_key?: string;
          p_key_id: string;
          p_link_id: string;
          p_max_bytes: number;
          p_max_entries: number;
        };
        Returns: Json;
      };
      site_reads_shard: {
        Args: { p_address: string; p_day: string };
        Returns: number;
      };
      spend_address_budget: {
        Args: {
          p_address: string;
          p_amount: number;
          p_kind: string;
          p_limit: number;
        };
        Returns: number;
      };
      spend_read_budget: {
        Args: { p_answer: Json; p_reads: Json; p_sent: string };
        Returns: undefined;
      };
      take_clip_entries: {
        Args: { p_clip_id: string; p_count: number; p_through: number };
        Returns: boolean;
      };
      update_clip_at_version: {
        Args: {
          p_address?: string;
          p_address_bytes?: number;
          p_address_rewrite_bytes?: number;
          p_change: Json;
          p_clip_id: string;
          p_idempotency_key?: string;
          p_kind?: string;
          p_version: number;
        };
        Returns: Json;
      };
      whole_clip: { Args: { p_clip_id: string }; Returns: Json };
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
