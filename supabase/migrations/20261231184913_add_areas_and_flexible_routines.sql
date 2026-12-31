
  create table "public"."areas" (
    "id" text not null,
    "user_id" uuid not null,
    "builtin_key" text,
    "name" text not null default ''::text,
    "icon" text not null,
    "position" text not null,
    "enabled" boolean not null default true,
    "created_at" timestamp with time zone not null default timezone('utc'::text, now()),
    "updated_at" timestamp with time zone not null default timezone('utc'::text, now()),
    "deleted_at" timestamp with time zone,
    "client_updated_at" timestamp with time zone not null default timezone('utc'::text, now()),
    "revision" bigint not null default 1
      );


alter table "public"."areas" enable row level security;


  create table "public"."recurrence_adjustments" (
    "id" text not null,
    "user_id" uuid not null,
    "recurrence_id" text not null,
    "planned_date" date not null,
    "moved_to" date,
    "alternative_id" text,
    "timing" jsonb,
    "skipped" boolean not null default false,
    "extra" boolean not null default false,
    "created_at" timestamp with time zone not null default timezone('utc'::text, now()),
    "updated_at" timestamp with time zone not null default timezone('utc'::text, now()),
    "deleted_at" timestamp with time zone,
    "client_updated_at" timestamp with time zone not null default timezone('utc'::text, now()),
    "revision" bigint not null default 1
      );


alter table "public"."recurrence_adjustments" enable row level security;

alter table "public"."category_tags" add column "area_id" text;

alter table "public"."checklist_items" add column "area_id" text;

alter table "public"."recurrence_responses" add column "execution" jsonb;

alter table "public"."recurrences" add column "area_id" text;

CREATE UNIQUE INDEX areas_id_user_id_key ON public.areas USING btree (id, user_id);

CREATE UNIQUE INDEX areas_pkey ON public.areas USING btree (id);

CREATE INDEX areas_user_id_idx ON public.areas USING btree (user_id);

CREATE UNIQUE INDEX recurrence_adjustments_occurrence_key ON public.recurrence_adjustments USING btree (user_id, recurrence_id, planned_date);

CREATE UNIQUE INDEX recurrence_adjustments_pkey ON public.recurrence_adjustments USING btree (id);

alter table "public"."areas" add constraint "areas_pkey" PRIMARY KEY using index "areas_pkey";

alter table "public"."recurrence_adjustments" add constraint "recurrence_adjustments_pkey" PRIMARY KEY using index "recurrence_adjustments_pkey";

alter table "public"."areas" add constraint "areas_builtin_key_check" CHECK (((builtin_key IS NULL) OR (builtin_key = ANY (ARRAY['personal'::text, 'work'::text, 'studies'::text])))) not valid;

alter table "public"."areas" validate constraint "areas_builtin_key_check";

alter table "public"."areas" add constraint "areas_icon_check" CHECK (((char_length(icon) >= 1) AND (char_length(icon) <= 40))) not valid;

alter table "public"."areas" validate constraint "areas_icon_check";

alter table "public"."areas" add constraint "areas_id_owner_check" CHECK (
CASE
    WHEN (builtin_key IS NULL) THEN (id !~~ 'area:%'::text)
    ELSE (id = ((('area:user:'::text || (user_id)::text) || ':'::text) || builtin_key))
END) not valid;

alter table "public"."areas" validate constraint "areas_id_owner_check";

alter table "public"."areas" add constraint "areas_id_user_id_key" UNIQUE using index "areas_id_user_id_key";

alter table "public"."areas" add constraint "areas_name_check" CHECK (((char_length(name) <= 40) AND ((builtin_key IS NOT NULL) OR (btrim(name) <> ''::text)))) not valid;

alter table "public"."areas" validate constraint "areas_name_check";

alter table "public"."areas" add constraint "areas_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE not valid;

alter table "public"."areas" validate constraint "areas_user_id_fkey";

alter table "public"."recurrence_adjustments" add constraint "recurrence_adjustments_id_owner_check" CHECK ((id ~~ (('ra:user:'::text || (user_id)::text) || ':%'::text))) not valid;

alter table "public"."recurrence_adjustments" validate constraint "recurrence_adjustments_id_owner_check";

alter table "public"."recurrence_adjustments" add constraint "recurrence_adjustments_occurrence_key" UNIQUE using index "recurrence_adjustments_occurrence_key";

alter table "public"."recurrence_adjustments" add constraint "recurrence_adjustments_recurrence_fkey" FOREIGN KEY (recurrence_id, user_id) REFERENCES public.recurrences(id, user_id) ON DELETE CASCADE not valid;

alter table "public"."recurrence_adjustments" validate constraint "recurrence_adjustments_recurrence_fkey";

alter table "public"."recurrence_adjustments" add constraint "recurrence_adjustments_timing_check" CHECK (((timing IS NULL) OR (jsonb_typeof(timing) = 'object'::text))) not valid;

alter table "public"."recurrence_adjustments" validate constraint "recurrence_adjustments_timing_check";

alter table "public"."recurrence_adjustments" add constraint "recurrence_adjustments_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE not valid;

alter table "public"."recurrence_adjustments" validate constraint "recurrence_adjustments_user_id_fkey";

alter table "public"."recurrence_responses" add constraint "recurrence_responses_execution_check" CHECK (((execution IS NULL) OR (jsonb_typeof(execution) = 'object'::text))) not valid;

alter table "public"."recurrence_responses" validate constraint "recurrence_responses_execution_check";

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.apply_account_operation_batch(p_operation_id uuid, p_mutations jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  authenticated_user_id uuid := auth.uid();
  base_revision bigint;
  entity_id text;
  entity_type text;
  inserted_receipts integer;
  mutation jsonb;
  mutation_payload jsonb;
  mutation_results jsonb := '[]'::jsonb;
  operation_result jsonb;
  request_hash text;
  stored_hash text;
  stored_result jsonb;
  written_revision bigint;
begin
  set local lock_timeout = '3s';
  set local statement_timeout = '20s';

  if authenticated_user_id is null then
    raise exception using errcode = '42501', message = 'authentication_required';
  end if;

  if not public.current_user_has_app_access() then
    raise exception using errcode = '42501', message = 'account_access_required';
  end if;

  if p_operation_id is null then
    raise exception using errcode = '22023', message = 'operation_id_required';
  end if;

  if jsonb_typeof(p_mutations) is distinct from 'array'
    or jsonb_array_length(p_mutations) = 0
    or jsonb_array_length(p_mutations) > 100 then
    raise exception using errcode = '22023', message = 'invalid_mutation_count';
  end if;

  request_hash := encode(extensions.digest(p_mutations::text, 'sha256'), 'hex');

  perform public.purge_account_operation_receipts(authenticated_user_id);

  insert into public.account_operation_receipts (
    user_id,
    operation_id,
    request_hash
  )
  values (
    authenticated_user_id,
    p_operation_id,
    request_hash
  )
  on conflict (user_id, operation_id) do nothing;

  get diagnostics inserted_receipts = row_count;

  if inserted_receipts = 0 then
    select receipt.request_hash, receipt.result
    into stored_hash, stored_result
    from public.account_operation_receipts as receipt
    where receipt.user_id = authenticated_user_id
      and receipt.operation_id = p_operation_id;

    if stored_hash is distinct from request_hash then
      raise exception using errcode = '22023', message = 'operation_id_payload_mismatch';
    end if;

    if stored_result is null then
      raise exception using errcode = 'PT409', message = 'operation_in_progress';
    end if;

    return stored_result;
  end if;

  for mutation in select value from jsonb_array_elements(p_mutations)
  loop
    if jsonb_typeof(mutation) is distinct from 'object'
      or jsonb_typeof(mutation -> 'payload') is distinct from 'object' then
      raise exception using errcode = '22023', message = 'invalid_mutation';
    end if;

    entity_type := mutation ->> 'entity_type';
    mutation_payload := mutation -> 'payload';
    entity_id := mutation_payload ->> 'id';
    base_revision := nullif(mutation ->> 'base_revision', '')::bigint;
    written_revision := null;

    if entity_id is null or length(entity_id) = 0 or length(entity_id) > 200 then
      raise exception using errcode = '22023', message = 'invalid_entity_id';
    end if;

    if entity_type = 'area' then
      if base_revision is null then
        insert into public.areas (
          id,
          user_id,
          builtin_key,
          name,
          icon,
          position,
          enabled,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'builtin_key',
          coalesce(mutation_payload ->> 'name', ''),
          mutation_payload ->> 'icon',
          mutation_payload ->> 'position',
          coalesce((mutation_payload ->> 'enabled')::boolean, true),
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        on conflict (id) do nothing
        returning revision into written_revision;
      else
        update public.areas
        set
          name = coalesce(mutation_payload ->> 'name', ''),
          icon = mutation_payload ->> 'icon',
          position = mutation_payload ->> 'position',
          enabled = coalesce((mutation_payload ->> 'enabled')::boolean, true),
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'categoryTag' then
      if base_revision is null then
        insert into public.category_tags (
          id,
          user_id,
          area_id,
          name,
          color_hex,
          surface,
          position,
          use_own_name,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'area_id',
          mutation_payload ->> 'name',
          mutation_payload ->> 'color_hex',
          mutation_payload ->> 'surface',
          mutation_payload ->> 'position',
          coalesce((mutation_payload ->> 'use_own_name')::boolean, false),
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        returning revision into written_revision;
      else
        update public.category_tags
        set
          area_id = case
            when mutation_payload ? 'area_id' then mutation_payload ->> 'area_id'
            else area_id
          end,
          name = mutation_payload ->> 'name',
          color_hex = mutation_payload ->> 'color_hex',
          surface = mutation_payload ->> 'surface',
          position = mutation_payload ->> 'position',
          use_own_name = coalesce((mutation_payload ->> 'use_own_name')::boolean, false),
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'dailyEntry' then
      if base_revision is null then
        insert into public.daily_entries (
          id,
          user_id,
          date,
          timezone,
          item_count,
          completed_count,
          category_tag_ids,
          category_summaries,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'date',
          mutation_payload ->> 'timezone',
          coalesce((mutation_payload ->> 'item_count')::integer, 0),
          coalesce((mutation_payload ->> 'completed_count')::integer, 0),
          coalesce(
            array(
              select jsonb_array_elements_text(mutation_payload -> 'category_tag_ids')
            ),
            '{}'::text[]
          ),
          coalesce(mutation_payload -> 'category_summaries', '[]'::jsonb),
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        returning revision into written_revision;
      else
        update public.daily_entries
        set
          date = mutation_payload ->> 'date',
          timezone = mutation_payload ->> 'timezone',
          item_count = coalesce((mutation_payload ->> 'item_count')::integer, 0),
          completed_count = coalesce((mutation_payload ->> 'completed_count')::integer, 0),
          category_tag_ids = coalesce(
            array(
              select jsonb_array_elements_text(mutation_payload -> 'category_tag_ids')
            ),
            '{}'::text[]
          ),
          category_summaries = coalesce(
            mutation_payload -> 'category_summaries',
            '[]'::jsonb
          ),
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'checklistItem' then
      if base_revision is null then
        insert into public.checklist_items (
          id,
          user_id,
          area_id,
          daily_entry_id,
          parent_id,
          category_tag_id,
          text,
          scheduled_time,
          checked,
          ignored,
          mark_level,
          bold,
          priority,
          collapsed,
          sort_rank,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'area_id',
          mutation_payload ->> 'daily_entry_id',
          mutation_payload ->> 'parent_id',
          mutation_payload ->> 'category_tag_id',
          coalesce(mutation_payload ->> 'text', ''),
          mutation_payload ->> 'scheduled_time',
          coalesce((mutation_payload ->> 'checked')::boolean, false),
          coalesce((mutation_payload ->> 'ignored')::boolean, false),
          coalesce((mutation_payload ->> 'mark_level')::smallint, 0),
          coalesce((mutation_payload ->> 'bold')::boolean, false),
          coalesce((mutation_payload ->> 'priority')::boolean, false),
          coalesce((mutation_payload ->> 'collapsed')::boolean, false),
          mutation_payload ->> 'sort_rank',
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        returning revision into written_revision;
      else
        update public.checklist_items
        set
          area_id = case
            when mutation_payload ? 'area_id' then mutation_payload ->> 'area_id'
            else area_id
          end,
          daily_entry_id = mutation_payload ->> 'daily_entry_id',
          parent_id = mutation_payload ->> 'parent_id',
          category_tag_id = mutation_payload ->> 'category_tag_id',
          text = coalesce(mutation_payload ->> 'text', ''),
          scheduled_time = mutation_payload ->> 'scheduled_time',
          checked = coalesce((mutation_payload ->> 'checked')::boolean, false),
          ignored = coalesce((mutation_payload ->> 'ignored')::boolean, false),
          mark_level = coalesce((mutation_payload ->> 'mark_level')::smallint, 0),
          bold = coalesce((mutation_payload ->> 'bold')::boolean, false),
          priority = coalesce((mutation_payload ->> 'priority')::boolean, false),
          collapsed = coalesce((mutation_payload ->> 'collapsed')::boolean, false),
          sort_rank = mutation_payload ->> 'sort_rank',
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'goalGroup' then
      if base_revision is null then
        insert into public.goal_groups (
          id,
          user_id,
          category_tag_id,
          title,
          sort_rank,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'category_tag_id',
          coalesce(mutation_payload ->> 'title', ''),
          mutation_payload ->> 'sort_rank',
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        returning revision into written_revision;
      else
        update public.goal_groups
        set
          category_tag_id = mutation_payload ->> 'category_tag_id',
          title = coalesce(mutation_payload ->> 'title', ''),
          sort_rank = mutation_payload ->> 'sort_rank',
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'goal' then
      if base_revision is null then
        insert into public.goals (
          id,
          user_id,
          group_id,
          category_tag_id,
          title,
          due_date,
          completed_at,
          sort_rank,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'group_id',
          mutation_payload ->> 'category_tag_id',
          coalesce(mutation_payload ->> 'title', ''),
          (mutation_payload ->> 'due_date')::date,
          (mutation_payload ->> 'completed_at')::timestamptz,
          mutation_payload ->> 'sort_rank',
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        returning revision into written_revision;
      else
        update public.goals
        set
          group_id = mutation_payload ->> 'group_id',
          category_tag_id = mutation_payload ->> 'category_tag_id',
          title = coalesce(mutation_payload ->> 'title', ''),
          due_date = (mutation_payload ->> 'due_date')::date,
          completed_at = (mutation_payload ->> 'completed_at')::timestamptz,
          sort_rank = mutation_payload ->> 'sort_rank',
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'goalStep' then
      if base_revision is null then
        insert into public.goal_steps (
          id,
          user_id,
          goal_id,
          parent_id,
          category_tag_id,
          text,
          completed,
          ignored,
          mark_level,
          bold,
          priority,
          collapsed,
          scheduled_date,
          sort_rank,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'goal_id',
          mutation_payload ->> 'parent_id',
          mutation_payload ->> 'category_tag_id',
          coalesce(mutation_payload ->> 'text', ''),
          coalesce((mutation_payload ->> 'completed')::boolean, false),
          coalesce((mutation_payload ->> 'ignored')::boolean, false),
          coalesce((mutation_payload ->> 'mark_level')::smallint, 0),
          coalesce((mutation_payload ->> 'bold')::boolean, false),
          coalesce((mutation_payload ->> 'priority')::boolean, false),
          coalesce((mutation_payload ->> 'collapsed')::boolean, false),
          (mutation_payload ->> 'scheduled_date')::date,
          mutation_payload ->> 'sort_rank',
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        returning revision into written_revision;
      else
        update public.goal_steps
        set
          goal_id = mutation_payload ->> 'goal_id',
          parent_id = mutation_payload ->> 'parent_id',
          category_tag_id = mutation_payload ->> 'category_tag_id',
          text = coalesce(mutation_payload ->> 'text', ''),
          completed = coalesce((mutation_payload ->> 'completed')::boolean, false),
          ignored = coalesce((mutation_payload ->> 'ignored')::boolean, false),
          mark_level = coalesce((mutation_payload ->> 'mark_level')::smallint, 0),
          bold = coalesce((mutation_payload ->> 'bold')::boolean, false),
          priority = coalesce((mutation_payload ->> 'priority')::boolean, false),
          collapsed = coalesce((mutation_payload ->> 'collapsed')::boolean, false),
          scheduled_date = (mutation_payload ->> 'scheduled_date')::date,
          sort_rank = mutation_payload ->> 'sort_rank',
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'recurrence' then
      if base_revision is null then
        insert into public.recurrences (
          id,
          user_id,
          area_id,
          category_tag_id,
          text,
          bold,
          priority,
          children,
          schedule,
          content_history,
          measure,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'area_id',
          mutation_payload ->> 'category_tag_id',
          coalesce(mutation_payload ->> 'text', ''),
          coalesce((mutation_payload ->> 'bold')::boolean, false),
          coalesce((mutation_payload ->> 'priority')::boolean, false),
          coalesce(mutation_payload -> 'children', '[]'::jsonb),
          coalesce(mutation_payload -> 'schedule', '[]'::jsonb),
          coalesce(mutation_payload -> 'content_history', '[]'::jsonb),
          nullif(mutation_payload -> 'measure', 'null'::jsonb),
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        returning revision into written_revision;
      else
        update public.recurrences
        set
          area_id = case
            when mutation_payload ? 'area_id' then mutation_payload ->> 'area_id'
            else area_id
          end,
          category_tag_id = mutation_payload ->> 'category_tag_id',
          text = coalesce(mutation_payload ->> 'text', ''),
          bold = coalesce((mutation_payload ->> 'bold')::boolean, false),
          priority = coalesce((mutation_payload ->> 'priority')::boolean, false),
          children = coalesce(mutation_payload -> 'children', '[]'::jsonb),
          schedule = coalesce(mutation_payload -> 'schedule', '[]'::jsonb),
          content_history = coalesce(mutation_payload -> 'content_history', '[]'::jsonb),
          measure = case
            when mutation_payload ? 'measure'
              then nullif(mutation_payload -> 'measure', 'null'::jsonb)
            else measure
          end,
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'recurrenceAdjustment' then
      if base_revision is null then
        insert into public.recurrence_adjustments (
          id,
          user_id,
          recurrence_id,
          planned_date,
          moved_to,
          alternative_id,
          timing,
          skipped,
          extra,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'recurrence_id',
          (mutation_payload ->> 'planned_date')::date,
          (mutation_payload ->> 'moved_to')::date,
          mutation_payload ->> 'alternative_id',
          nullif(mutation_payload -> 'timing', 'null'::jsonb),
          coalesce((mutation_payload ->> 'skipped')::boolean, false),
          coalesce((mutation_payload ->> 'extra')::boolean, false),
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        on conflict (id) do nothing
        returning revision into written_revision;
      else
        update public.recurrence_adjustments
        set
          moved_to = (mutation_payload ->> 'moved_to')::date,
          alternative_id = mutation_payload ->> 'alternative_id',
          timing = nullif(mutation_payload -> 'timing', 'null'::jsonb),
          skipped = coalesce((mutation_payload ->> 'skipped')::boolean, false),
          extra = coalesce((mutation_payload ->> 'extra')::boolean, false),
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    elsif entity_type = 'recurrenceResponse' then
      if base_revision is null then
        insert into public.recurrence_responses (
          id,
          user_id,
          recurrence_id,
          date,
          item_id,
          status,
          quantity,
          target,
          unit,
          execution,
          deleted_at,
          client_updated_at
        )
        values (
          entity_id,
          authenticated_user_id,
          mutation_payload ->> 'recurrence_id',
          (mutation_payload ->> 'date')::date,
          mutation_payload ->> 'item_id',
          mutation_payload ->> 'status',
          (mutation_payload ->> 'quantity')::numeric,
          (mutation_payload ->> 'target')::numeric,
          mutation_payload ->> 'unit',
          nullif(mutation_payload -> 'execution', 'null'::jsonb),
          (mutation_payload ->> 'deleted_at')::timestamptz,
          coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        )
        on conflict (id) do nothing
        returning revision into written_revision;
      else
        update public.recurrence_responses
        set
          status = mutation_payload ->> 'status',
          quantity = case
            when mutation_payload ? 'quantity'
              then (mutation_payload ->> 'quantity')::numeric
            else quantity
          end,
          target = case
            when mutation_payload ? 'target'
              then (mutation_payload ->> 'target')::numeric
            else target
          end,
          unit = case
            when mutation_payload ? 'unit' then mutation_payload ->> 'unit'
            else unit
          end,
          execution = case
            when mutation_payload ? 'execution'
              then nullif(mutation_payload -> 'execution', 'null'::jsonb)
            else execution
          end,
          deleted_at = (mutation_payload ->> 'deleted_at')::timestamptz,
          client_updated_at = coalesce(
            (mutation_payload ->> 'client_updated_at')::timestamptz,
            timezone('utc', now())
          )
        where id = entity_id
          and user_id = authenticated_user_id
          and revision = base_revision
        returning revision into written_revision;
      end if;
    else
      raise exception using errcode = '22023', message = 'unsupported_entity_type';
    end if;

    if written_revision is null then
      raise exception using errcode = 'PT409', message = 'stale_revision';
    end if;

    mutation_results := mutation_results || jsonb_build_array(
      jsonb_build_object(
        'entityType', entity_type,
        'id', entity_id,
        'revision', written_revision
      )
    );
  end loop;

  operation_result := jsonb_build_object(
    'operationId', p_operation_id::text,
    'mutations', mutation_results
  );

  update public.account_operation_receipts
  set result = operation_result
  where user_id = authenticated_user_id
    and operation_id = p_operation_id;

  return operation_result;
end;
$function$
;

grant delete on table "public"."areas" to "anon";

grant insert on table "public"."areas" to "anon";

grant references on table "public"."areas" to "anon";

grant select on table "public"."areas" to "anon";

grant trigger on table "public"."areas" to "anon";

grant truncate on table "public"."areas" to "anon";

grant update on table "public"."areas" to "anon";

grant delete on table "public"."areas" to "authenticated";

grant insert on table "public"."areas" to "authenticated";

grant references on table "public"."areas" to "authenticated";

grant select on table "public"."areas" to "authenticated";

grant trigger on table "public"."areas" to "authenticated";

grant truncate on table "public"."areas" to "authenticated";

grant update on table "public"."areas" to "authenticated";

grant delete on table "public"."areas" to "service_role";

grant insert on table "public"."areas" to "service_role";

grant references on table "public"."areas" to "service_role";

grant select on table "public"."areas" to "service_role";

grant trigger on table "public"."areas" to "service_role";

grant truncate on table "public"."areas" to "service_role";

grant update on table "public"."areas" to "service_role";

grant delete on table "public"."recurrence_adjustments" to "anon";

grant insert on table "public"."recurrence_adjustments" to "anon";

grant references on table "public"."recurrence_adjustments" to "anon";

grant select on table "public"."recurrence_adjustments" to "anon";

grant trigger on table "public"."recurrence_adjustments" to "anon";

grant truncate on table "public"."recurrence_adjustments" to "anon";

grant update on table "public"."recurrence_adjustments" to "anon";

grant delete on table "public"."recurrence_adjustments" to "authenticated";

grant insert on table "public"."recurrence_adjustments" to "authenticated";

grant references on table "public"."recurrence_adjustments" to "authenticated";

grant select on table "public"."recurrence_adjustments" to "authenticated";

grant trigger on table "public"."recurrence_adjustments" to "authenticated";

grant truncate on table "public"."recurrence_adjustments" to "authenticated";

grant update on table "public"."recurrence_adjustments" to "authenticated";

grant delete on table "public"."recurrence_adjustments" to "service_role";

grant insert on table "public"."recurrence_adjustments" to "service_role";

grant references on table "public"."recurrence_adjustments" to "service_role";

grant select on table "public"."recurrence_adjustments" to "service_role";

grant trigger on table "public"."recurrence_adjustments" to "service_role";

grant truncate on table "public"."recurrence_adjustments" to "service_role";

grant update on table "public"."recurrence_adjustments" to "service_role";


  create policy "Users can delete own areas"
  on "public"."areas"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));



  create policy "Users can insert own areas"
  on "public"."areas"
  as permissive
  for insert
  to authenticated
with check (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));



  create policy "Users can read own areas"
  on "public"."areas"
  as permissive
  for select
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));



  create policy "Users can update own areas"
  on "public"."areas"
  as permissive
  for update
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)))
with check (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));



  create policy "Users can delete own recurrence_adjustments"
  on "public"."recurrence_adjustments"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));



  create policy "Users can insert own recurrence_adjustments"
  on "public"."recurrence_adjustments"
  as permissive
  for insert
  to authenticated
with check (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));



  create policy "Users can read own recurrence_adjustments"
  on "public"."recurrence_adjustments"
  as permissive
  for select
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));



  create policy "Users can update own recurrence_adjustments"
  on "public"."recurrence_adjustments"
  as permissive
  for update
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)))
with check (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access)));


CREATE TRIGGER areas_bump_revision BEFORE INSERT OR UPDATE ON public.areas FOR EACH ROW EXECUTE FUNCTION public.bump_entity_revision();

CREATE TRIGGER recurrence_adjustments_bump_revision BEFORE INSERT OR UPDATE ON public.recurrence_adjustments FOR EACH ROW EXECUTE FUNCTION public.bump_entity_revision();


