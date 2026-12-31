begin;
select plan(14);

insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change,
  email_change_token_current,
  phone_change,
  phone_change_token,
  reauthentication_token,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
values
  (
    '00000000-0000-0000-0000-000000000000',
    '71000000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    'recurrence-owner@example.test',
    '',
    timezone('utc', now()),
    '', '', '', '', '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    timezone('utc', now()),
    timezone('utc', now())
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '72000000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    'recurrence-foreign@example.test',
    '',
    timezone('utc', now()),
    '', '', '', '', '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    timezone('utc', now()),
    timezone('utc', now())
  );

insert into public.account_access (email, active)
values
  ('recurrence-owner@example.test', true),
  ('recurrence-foreign@example.test', true);

insert into public.daily_entries (id, user_id, date, timezone)
values ('own-day', '71000000-0000-0000-0000-000000000001', '2026-11-10', 'America/Sao_Paulo');

insert into public.areas (id, user_id, name, icon, position)
values ('foreign-area', '72000000-0000-0000-0000-000000000002', 'Foreign', 'shapes', 'a0');

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"71000000-0000-0000-0000-000000000001","email":"recurrence-owner@example.test","role":"authenticated"}',
  true
);

select is(
  jsonb_array_length(public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000001',
      '[{"entity_type": "area", "base_revision": null, "payload": {"id": "area:user:71000000-0000-0000-0000-000000000001:work", "builtin_key": "work", "name": "", "icon": "work", "position": "K", "enabled": true}},{"entity_type": "checklistItem", "base_revision": null, "payload": {"id": "own-item", "daily_entry_id": "own-day", "area_id": "area:user:71000000-0000-0000-0000-000000000001:work", "text": "Task", "sort_rank": "U"}},{"entity_type": "recurrence", "base_revision": null, "payload": {"id": "own-recurrence", "area_id": "area:user:71000000-0000-0000-0000-000000000001:work", "text": "Training", "schedule": [{"from": "2026-11-01", "rule": {"kind": "flexible"}}]}},{"entity_type": "recurrenceAdjustment", "base_revision": null, "payload": {"id": "ra:user:71000000-0000-0000-0000-000000000001:own-recurrence:2026-11-10", "recurrence_id": "own-recurrence", "planned_date": "2026-11-10", "moved_to": "2026-11-11", "alternative_id": "walk", "timing": {"kind": "none"}, "skipped": false, "extra": false}},{"entity_type": "recurrenceResponse", "base_revision": null, "payload": {"id": "rr:user:71000000-0000-0000-0000-000000000001:own-recurrence:2026-11-10:root", "recurrence_id": "own-recurrence", "date": "2026-11-10", "item_id": null, "status": "done", "execution": {"plannedDate": "2026-11-10"}}}]'::jsonb
    ) -> 'mutations'),
  5,
  'a batch applies an area, its members, an adjustment and an execution'
);

select results_eq(
  $$select area_id from public.checklist_items where id = 'own-item'
    union all select area_id from public.recurrences where id = 'own-recurrence'$$,
  $$values ('area:user:71000000-0000-0000-0000-000000000001:work'::text), ('area:user:71000000-0000-0000-0000-000000000001:work'::text)$$,
  'members keep their area'
);

select lives_ok(
  $$select public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000002',
      '[{"entity_type": "checklistItem", "base_revision": 1, "payload": {"id": "own-item", "daily_entry_id": "own-day", "text": "Renamed", "sort_rank": "U"}},{"entity_type": "recurrence", "base_revision": 1, "payload": {"id": "own-recurrence", "text": "Renamed"}},{"entity_type": "recurrenceResponse", "base_revision": 1, "payload": {"id": "rr:user:71000000-0000-0000-0000-000000000001:own-recurrence:2026-11-10:root", "status": "not_done"}}]'::jsonb
    )$$,
  'a previous client can still update the same rows'
);

select results_eq(
  $$select item.area_id, recurrence.area_id, response.execution ->> 'plannedDate'
    from public.checklist_items item, public.recurrences recurrence, public.recurrence_responses response
    where item.id = 'own-item' and recurrence.id = 'own-recurrence' and response.id = 'rr:user:71000000-0000-0000-0000-000000000001:own-recurrence:2026-11-10:root'$$,
  $$values ('area:user:71000000-0000-0000-0000-000000000001:work'::text, 'area:user:71000000-0000-0000-0000-000000000001:work'::text, '2026-11-10'::text)$$,
  'absent fields are preserved for previous clients'
);

select lives_ok(
  $$select public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000003',
      '[{"entity_type": "checklistItem", "base_revision": 2, "payload": {"id": "own-item", "daily_entry_id": "own-day", "area_id": null, "text": "Renamed", "sort_rank": "U"}}]'::jsonb
    )$$,
  'an item can leave its area'
);

select is(
  (select area_id from public.checklist_items where id = 'own-item'),
  null,
  'an explicit null clears the area'
);

select throws_ok(
  $$select public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000004',
      '[{"entity_type": "area", "base_revision": null, "payload": {"id": "area:user:71000000-0000-0000-0000-000000000001:work", "builtin_key": "work", "name": "", "icon": "work", "position": "K"}}]'::jsonb
    )$$,
  'PT409', 'stale_revision',
  'a second device creating the same built-in area rebases'
);

select throws_ok(
  $$select public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000005',
      '[{"entity_type": "recurrenceAdjustment", "base_revision": null, "payload": {"id": "ra:user:71000000-0000-0000-0000-000000000001:own-recurrence:2026-11-10", "recurrence_id": "own-recurrence", "planned_date": "2026-11-10"}}]'::jsonb
    )$$,
  'PT409', 'stale_revision',
  'a second device adjusting the same occurrence rebases'
);

select results_eq(
  $$select public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000006',
      '[{"entity_type": "recurrenceAdjustment", "base_revision": 1, "payload": {"id": "ra:user:71000000-0000-0000-0000-000000000001:own-recurrence:2026-11-10", "recurrence_id": "own-recurrence", "planned_date": "2026-11-10", "moved_to": "2026-11-13", "timing": null, "skipped": true, "extra": false}}]'::jsonb
    ) -> 'mutations' -> 0 ->> 'revision'$$,
  $$values ('2'::text)$$,
  'an adjustment is updated through its revision'
);

select results_eq(
  $$select moved_to, timing, skipped from public.recurrence_adjustments where id = 'ra:user:71000000-0000-0000-0000-000000000001:own-recurrence:2026-11-10'$$,
  $$values ('2026-11-13'::date, null::jsonb, true)$$,
  'the update replaces the adjustment'
);

select throws_ok(
  $$select public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000007',
      '[{"entity_type": "area", "base_revision": null, "payload": {"id": "area:user:72000000-0000-0000-0000-000000000002:work", "builtin_key": "work", "name": "", "icon": "work", "position": "K"}}]'::jsonb
    )$$,
  '23514', null,
  'a built-in area id must belong to the session user'
);

select throws_ok(
  $$select public.apply_account_operation_batch(
      '74000000-0000-0000-0000-000000000008',
      '[{"entity_type": "recurrenceAdjustment", "base_revision": null, "payload": {"id": "ra:user:72000000-0000-0000-0000-000000000002:own-recurrence:2026-11-12", "recurrence_id": "own-recurrence", "planned_date": "2026-11-12"}}]'::jsonb
    )$$,
  '23514', null,
  'an adjustment id must belong to the session user'
);

select is(
  (select count(*) from public.areas where id = 'foreign-area'),
  0::bigint,
  'areas of another account are not readable'
);

select throws_ok(
  $$insert into public.areas (id, user_id, name, icon, position)
    values ('stolen', '72000000-0000-0000-0000-000000000002', 'Stolen', 'shapes', 'a0')$$,
  '42501', null,
  'areas cannot be written for another account'
);

select * from finish();
rollback;
