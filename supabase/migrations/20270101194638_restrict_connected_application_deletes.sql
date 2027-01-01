drop policy "Users can delete own areas" on "public"."areas";

drop policy "Users can delete own category_tags" on "public"."category_tags";

drop policy "Users can delete own checklist_items" on "public"."checklist_items";

drop policy "Users can delete own daily_entries" on "public"."daily_entries";

drop policy "Users can delete own goal_groups" on "public"."goal_groups";

drop policy "Users can delete own goal_steps" on "public"."goal_steps";

drop policy "Users can delete own goals" on "public"."goals";

drop policy "Users can delete own profile" on "public"."profiles";

drop policy "Users can delete own recurrence_adjustments" on "public"."recurrence_adjustments";

drop policy "Users can delete own recurrence_responses" on "public"."recurrence_responses";

drop policy "Users can delete own recurrences" on "public"."recurrences";

drop policy "Users can delete own user_preferences" on "public"."user_preferences";


  create policy "Users can delete own areas"
  on "public"."areas"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own category_tags"
  on "public"."category_tags"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own checklist_items"
  on "public"."checklist_items"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own daily_entries"
  on "public"."daily_entries"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own goal_groups"
  on "public"."goal_groups"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own goal_steps"
  on "public"."goal_steps"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own goals"
  on "public"."goals"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own profile"
  on "public"."profiles"
  as permissive
  for delete
  to authenticated
using (((id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own recurrence_adjustments"
  on "public"."recurrence_adjustments"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own recurrence_responses"
  on "public"."recurrence_responses"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own recurrences"
  on "public"."recurrences"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



  create policy "Users can delete own user_preferences"
  on "public"."user_preferences"
  as permissive
  for delete
  to authenticated
using (((user_id = ( SELECT auth.uid() AS uid)) AND ( SELECT public.current_user_has_app_access() AS current_user_has_app_access) AND ((( SELECT auth.jwt() AS jwt) ->> 'client_id'::text) IS NULL)));



