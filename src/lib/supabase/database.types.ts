export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      account_access: {
        Row: {
          active: boolean;
          created_at: string;
          email: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          email: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          email?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      account_operation_receipts: {
        Row: {
          created_at: string;
          operation_id: string;
          request_hash: string;
          result: Json | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          operation_id: string;
          request_hash: string;
          result?: Json | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          operation_id?: string;
          request_hash?: string;
          result?: Json | null;
          user_id?: string;
        };
        Relationships: [];
      };
      areas: {
        Row: {
          builtin_key: string | null;
          client_updated_at: string;
          created_at: string;
          deleted_at: string | null;
          enabled: boolean;
          icon: string;
          id: string;
          name: string;
          position: string;
          revision: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          builtin_key?: string | null;
          client_updated_at?: string;
          created_at?: string;
          deleted_at?: string | null;
          enabled?: boolean;
          icon: string;
          id: string;
          name?: string;
          position: string;
          revision?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          builtin_key?: string | null;
          client_updated_at?: string;
          created_at?: string;
          deleted_at?: string | null;
          enabled?: boolean;
          icon?: string;
          id?: string;
          name?: string;
          position?: string;
          revision?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      category_tags: {
        Row: {
          area_id: string | null;
          client_updated_at: string;
          color_hex: string;
          created_at: string;
          deleted_at: string | null;
          id: string;
          name: string;
          position: string;
          revision: number;
          surface: string;
          updated_at: string;
          use_own_name: boolean;
          user_id: string;
        };
        Insert: {
          area_id?: string | null;
          client_updated_at?: string;
          color_hex: string;
          created_at?: string;
          deleted_at?: string | null;
          id: string;
          name: string;
          position: string;
          revision?: number;
          surface: string;
          updated_at?: string;
          use_own_name?: boolean;
          user_id: string;
        };
        Update: {
          area_id?: string | null;
          client_updated_at?: string;
          color_hex?: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          name?: string;
          position?: string;
          revision?: number;
          surface?: string;
          updated_at?: string;
          use_own_name?: boolean;
          user_id?: string;
        };
        Relationships: [];
      };
      checklist_items: {
        Row: {
          area_id: string | null;
          bold: boolean;
          category_tag_id: string | null;
          checked: boolean;
          client_updated_at: string;
          collapsed: boolean;
          created_at: string;
          daily_entry_id: string;
          deleted_at: string | null;
          id: string;
          ignored: boolean;
          mark_level: number;
          parent_id: string | null;
          priority: boolean;
          revision: number;
          scheduled_time: string | null;
          sort_rank: string;
          text: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          area_id?: string | null;
          bold?: boolean;
          category_tag_id?: string | null;
          checked?: boolean;
          client_updated_at?: string;
          collapsed?: boolean;
          created_at?: string;
          daily_entry_id: string;
          deleted_at?: string | null;
          id: string;
          ignored?: boolean;
          mark_level?: number;
          parent_id?: string | null;
          priority?: boolean;
          revision?: number;
          scheduled_time?: string | null;
          sort_rank: string;
          text?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          area_id?: string | null;
          bold?: boolean;
          category_tag_id?: string | null;
          checked?: boolean;
          client_updated_at?: string;
          collapsed?: boolean;
          created_at?: string;
          daily_entry_id?: string;
          deleted_at?: string | null;
          id?: string;
          ignored?: boolean;
          mark_level?: number;
          parent_id?: string | null;
          priority?: boolean;
          revision?: number;
          scheduled_time?: string | null;
          sort_rank?: string;
          text?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'checklist_items_category_tag_fkey';
            columns: ['category_tag_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'category_tags';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'checklist_items_daily_entry_fkey';
            columns: ['daily_entry_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'daily_entries';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'checklist_items_parent_fkey';
            columns: ['parent_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'checklist_items';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      daily_entries: {
        Row: {
          category_summaries: Json;
          category_tag_ids: string[];
          client_updated_at: string;
          completed_count: number;
          created_at: string;
          date: string;
          deleted_at: string | null;
          id: string;
          item_count: number;
          revision: number;
          timezone: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          category_summaries?: Json;
          category_tag_ids?: string[];
          client_updated_at?: string;
          completed_count?: number;
          created_at?: string;
          date: string;
          deleted_at?: string | null;
          id: string;
          item_count?: number;
          revision?: number;
          timezone: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          category_summaries?: Json;
          category_tag_ids?: string[];
          client_updated_at?: string;
          completed_count?: number;
          created_at?: string;
          date?: string;
          deleted_at?: string | null;
          id?: string;
          item_count?: number;
          revision?: number;
          timezone?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      goal_groups: {
        Row: {
          category_tag_id: string | null;
          client_updated_at: string;
          created_at: string;
          deleted_at: string | null;
          id: string;
          revision: number;
          sort_rank: string;
          title: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          category_tag_id?: string | null;
          client_updated_at?: string;
          created_at?: string;
          deleted_at?: string | null;
          id: string;
          revision?: number;
          sort_rank: string;
          title?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          category_tag_id?: string | null;
          client_updated_at?: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          revision?: number;
          sort_rank?: string;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'goal_groups_category_tag_fkey';
            columns: ['category_tag_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'category_tags';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      goal_steps: {
        Row: {
          bold: boolean;
          category_tag_id: string | null;
          client_updated_at: string;
          collapsed: boolean;
          completed: boolean;
          created_at: string;
          deleted_at: string | null;
          goal_id: string;
          id: string;
          ignored: boolean;
          mark_level: number;
          parent_id: string | null;
          priority: boolean;
          revision: number;
          scheduled_date: string | null;
          sort_rank: string;
          text: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          bold?: boolean;
          category_tag_id?: string | null;
          client_updated_at?: string;
          collapsed?: boolean;
          completed?: boolean;
          created_at?: string;
          deleted_at?: string | null;
          goal_id: string;
          id: string;
          ignored?: boolean;
          mark_level?: number;
          parent_id?: string | null;
          priority?: boolean;
          revision?: number;
          scheduled_date?: string | null;
          sort_rank: string;
          text?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          bold?: boolean;
          category_tag_id?: string | null;
          client_updated_at?: string;
          collapsed?: boolean;
          completed?: boolean;
          created_at?: string;
          deleted_at?: string | null;
          goal_id?: string;
          id?: string;
          ignored?: boolean;
          mark_level?: number;
          parent_id?: string | null;
          priority?: boolean;
          revision?: number;
          scheduled_date?: string | null;
          sort_rank?: string;
          text?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'goal_steps_category_tag_fkey';
            columns: ['category_tag_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'category_tags';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'goal_steps_goal_fkey';
            columns: ['goal_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'goals';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'goal_steps_parent_fkey';
            columns: ['parent_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'goal_steps';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      goals: {
        Row: {
          category_tag_id: string | null;
          client_updated_at: string;
          completed_at: string | null;
          created_at: string;
          deleted_at: string | null;
          due_date: string | null;
          group_id: string | null;
          id: string;
          revision: number;
          sort_rank: string;
          title: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          category_tag_id?: string | null;
          client_updated_at?: string;
          completed_at?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          due_date?: string | null;
          group_id?: string | null;
          id: string;
          revision?: number;
          sort_rank: string;
          title?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          category_tag_id?: string | null;
          client_updated_at?: string;
          completed_at?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          due_date?: string | null;
          group_id?: string | null;
          id?: string;
          revision?: number;
          sort_rank?: string;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'goals_category_tag_fkey';
            columns: ['category_tag_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'category_tags';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'goals_group_fkey';
            columns: ['group_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'goal_groups';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          deleted_at: string | null;
          email: string;
          full_name: string | null;
          id: string;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          email: string;
          full_name?: string | null;
          id: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          email?: string;
          full_name?: string | null;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      recurrence_adjustments: {
        Row: {
          alternative_id: string | null;
          client_updated_at: string;
          created_at: string;
          deleted_at: string | null;
          extra: boolean;
          id: string;
          moved_to: string | null;
          planned_date: string;
          recurrence_id: string;
          revision: number;
          skipped: boolean;
          timing: Json | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          alternative_id?: string | null;
          client_updated_at?: string;
          created_at?: string;
          deleted_at?: string | null;
          extra?: boolean;
          id: string;
          moved_to?: string | null;
          planned_date: string;
          recurrence_id: string;
          revision?: number;
          skipped?: boolean;
          timing?: Json | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          alternative_id?: string | null;
          client_updated_at?: string;
          created_at?: string;
          deleted_at?: string | null;
          extra?: boolean;
          id?: string;
          moved_to?: string | null;
          planned_date?: string;
          recurrence_id?: string;
          revision?: number;
          skipped?: boolean;
          timing?: Json | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recurrence_adjustments_recurrence_fkey';
            columns: ['recurrence_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'recurrences';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      recurrence_responses: {
        Row: {
          client_updated_at: string;
          created_at: string;
          date: string;
          deleted_at: string | null;
          execution: Json | null;
          id: string;
          item_id: string | null;
          quantity: number | null;
          recurrence_id: string;
          revision: number;
          status: string;
          target: number | null;
          unit: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          client_updated_at?: string;
          created_at?: string;
          date: string;
          deleted_at?: string | null;
          execution?: Json | null;
          id: string;
          item_id?: string | null;
          quantity?: number | null;
          recurrence_id: string;
          revision?: number;
          status: string;
          target?: number | null;
          unit?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          client_updated_at?: string;
          created_at?: string;
          date?: string;
          deleted_at?: string | null;
          execution?: Json | null;
          id?: string;
          item_id?: string | null;
          quantity?: number | null;
          recurrence_id?: string;
          revision?: number;
          status?: string;
          target?: number | null;
          unit?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recurrence_responses_recurrence_fkey';
            columns: ['recurrence_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'recurrences';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      recurrences: {
        Row: {
          area_id: string | null;
          bold: boolean;
          category_tag_id: string | null;
          children: Json;
          client_updated_at: string;
          content_history: Json;
          created_at: string;
          deleted_at: string | null;
          id: string;
          measure: Json | null;
          priority: boolean;
          revision: number;
          schedule: Json;
          text: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          area_id?: string | null;
          bold?: boolean;
          category_tag_id?: string | null;
          children?: Json;
          client_updated_at?: string;
          content_history?: Json;
          created_at?: string;
          deleted_at?: string | null;
          id: string;
          measure?: Json | null;
          priority?: boolean;
          revision?: number;
          schedule?: Json;
          text?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          area_id?: string | null;
          bold?: boolean;
          category_tag_id?: string | null;
          children?: Json;
          client_updated_at?: string;
          content_history?: Json;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          measure?: Json | null;
          priority?: boolean;
          revision?: number;
          schedule?: Json;
          text?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recurrences_category_tag_fkey';
            columns: ['category_tag_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'category_tags';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      user_preferences: {
        Row: {
          created_at: string;
          key: string;
          updated_at: string;
          user_id: string;
          value: Json;
        };
        Insert: {
          created_at?: string;
          key: string;
          updated_at?: string;
          user_id: string;
          value?: Json;
        };
        Update: {
          created_at?: string;
          key?: string;
          updated_at?: string;
          user_id?: string;
          value?: Json;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      apply_account_operation_batch: {
        Args: { p_mutations: Json; p_operation_id: string };
        Returns: Json;
      };
      current_user_has_app_access: { Args: never; Returns: boolean };
      has_valid_recurrence_child_measures: {
        Args: { children: Json };
        Returns: boolean;
      };
      is_valid_recurrence_measure: {
        Args: { measure: Json };
        Returns: boolean;
      };
      merge_recurrence_child_measures: {
        Args: { next_children: Json; previous_children: Json };
        Returns: Json;
      };
      merge_recurrence_history_measures: {
        Args: {
          next_history: Json;
          previous_children: Json;
          previous_history: Json;
          previous_measure: Json;
        };
        Returns: Json;
      };
      purge_account_operation_receipts: {
        Args: { p_retention?: string; p_user_id?: string };
        Returns: number;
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  'public'
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] &
        DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] &
        DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema['Tables']
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema['Tables']
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema['Enums']
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema['CompositeTypes']
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
