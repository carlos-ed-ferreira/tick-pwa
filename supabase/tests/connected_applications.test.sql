begin;
select plan(9);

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
    '81000000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    'oauth-owner@example.test',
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
    '82000000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    'oauth-foreign@example.test',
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
  ('oauth-owner@example.test', true),
  ('oauth-foreign@example.test', true);

insert into public.goals (id, user_id, title, sort_rank)
values
  ('oauth-goal', '81000000-0000-0000-0000-000000000001', 'OWN', 'a0'),
  ('oauth-foreign-goal', '82000000-0000-0000-0000-000000000002', 'FOREIGN', 'a0');

select is(
  (select count(*) from pg_policies where schemaname = 'public' and cmd = 'DELETE' and qual !~ 'client_id'),
  0::bigint,
  'Every delete policy excludes connected applications'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"81000000-0000-0000-0000-000000000001","role":"authenticated","email":"oauth-owner@example.test","client_id":"91000000-0000-0000-0000-000000000001"}',
  true
);

select results_eq(
  'select id from public.goals',
  array['oauth-goal'],
  'Connected applications only read the authorizing account'
);

delete from public.goals where id = 'oauth-goal';
select is(
  (select count(*) from public.goals where id = 'oauth-goal'),
  1::bigint,
  'Connected applications cannot physically delete records'
);

select lives_ok(
  $$select public.apply_account_operation_batch(
    '93000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object(
      'entity_type', 'goal',
      'base_revision', (select revision from public.goals where id = 'oauth-goal'),
      'payload', (select to_jsonb(goal) - 'user_id' || '{"deleted_at":"2026-12-16T00:00:00Z"}'::jsonb from public.goals goal where id = 'oauth-goal')
    ))
  )$$,
  'Connected applications can soft delete through the account operation'
);
select isnt(
  (select deleted_at from public.goals where id = 'oauth-goal'),
  null,
  'The soft deleted record is preserved'
);

reset role;
update public.account_access set active = false where email = 'oauth-owner@example.test';
set local role authenticated;
select is(
  (select count(*) from public.goals),
  0::bigint,
  'Connected applications lose access with the account'
);
reset role;
update public.account_access set active = true where email = 'oauth-owner@example.test';
set local role authenticated;

select set_config(
  'request.jwt.claims',
  '{"sub":"81000000-0000-0000-0000-000000000001","role":"authenticated","email":"oauth-owner@example.test"}',
  true
);
delete from public.goals where id = 'oauth-foreign-goal';
delete from public.goals where id = 'oauth-goal';
select is(
  (select count(*) from public.goals where id = 'oauth-goal'),
  0::bigint,
  'The application session keeps its existing delete permission'
);

reset role;
select is(
  (select count(*) from public.goals where id = 'oauth-foreign-goal'),
  1::bigint,
  'Another account remains untouched'
);
select ok(
  (select bool_and(qual ~ 'auth.uid') from pg_policies where schemaname = 'public' and cmd = 'DELETE'),
  'Delete policies keep the ownership check'
);

select * from finish();
rollback;
