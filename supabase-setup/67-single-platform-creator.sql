-- ============================================================================
-- NepARENA — 67 · single platform creator/super-admin
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 60.
-- Removes the second legacy super-admin email from every runtime check:
-- the platform creator / sole super admin is aashish46ak@gmail.com only.
-- Covers: is_platform_super_admin() (migrations 20/24/46/49/60),
-- organizer_requests policies (21), posts_delete_platform_admin policy
-- and admin_delete_post RPC (47).
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) IN (
    'aashish46ak@gmail.com'
  );
$$;

-- organizer_requests policies (from migration 21, single-creator list)
DROP POLICY IF EXISTS "org_req_select_own_or_admin" ON public.organizer_requests;
CREATE POLICY "org_req_select_own_or_admin" ON public.organizer_requests
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'aashish46ak@gmail.com'
    )
  );

DROP POLICY IF EXISTS "org_req_update_own_or_admin" ON public.organizer_requests;
CREATE POLICY "org_req_update_own_or_admin" ON public.organizer_requests
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'aashish46ak@gmail.com'
    )
  );

DROP POLICY IF EXISTS "org_req_msg_select" ON public.organizer_request_messages;
CREATE POLICY "org_req_msg_select" ON public.organizer_request_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.organizer_requests r
      WHERE r.id = request_id
        AND (
          r.user_id = auth.uid()
          OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
            'aashish46ak@gmail.com'
          )
        )
    )
  );

DROP POLICY IF EXISTS "org_req_msg_insert" ON public.organizer_request_messages;
CREATE POLICY "org_req_msg_insert" ON public.organizer_request_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.organizer_requests r
      WHERE r.id = request_id
        AND (
          r.user_id = auth.uid()
          OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
            'aashish46ak@gmail.com'
          )
        )
    )
  );

DROP POLICY IF EXISTS "org_req_msg_update" ON public.organizer_request_messages;
CREATE POLICY "org_req_msg_update" ON public.organizer_request_messages
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.organizer_requests r
      WHERE r.id = request_id
        AND (
          r.user_id = auth.uid()
          OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
            'aashish46ak@gmail.com'
          )
        )
    )
  );

-- posts platform-admin delete (policy + RPC from migration 47)
DROP POLICY IF EXISTS "posts_delete_platform_admin" ON public.posts;
CREATE POLICY "posts_delete_platform_admin" ON public.posts
  FOR DELETE TO authenticated
  USING (
    lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'aashish46ak@gmail.com'
    )
  );

CREATE OR REPLACE FUNCTION public.admin_delete_post(p_post_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  email text := lower(coalesce(auth.jwt() ->> 'email', ''));
BEGIN
  IF email NOT IN ('aashish46ak@gmail.com') THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  DELETE FROM public.posts WHERE id = p_post_id;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_post(uuid) TO authenticated;

COMMIT;
