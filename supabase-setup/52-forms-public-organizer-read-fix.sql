-- Public organizer pages and their Forms directory evaluate this helper in RLS.
-- It returns false for anonymous callers; granting EXECUTE does not grant admin
-- rights or bypass any organizer/policy checks.
BEGIN;

GRANT EXECUTE ON FUNCTION public.is_platform_super_admin()
TO anon, authenticated, service_role;

COMMIT;
