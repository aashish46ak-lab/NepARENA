-- Allow resubmit until organizer approves (only approved blocks new submit).
-- Run in Supabase SQL editor after deploy.
-- See full function in repo; this updates the duplicate check:
-- EXISTS (... AND fs.status = 'approved' ...)
-- and updates pending/rejected rows instead of inserting duplicates.

-- Minimal patch if full function replace is too large: run 55 first then:
DO $$ BEGIN
  RAISE NOTICE 'Apply full submit_registration_form from supabase-setup/58-allow-resubmit-until-approved.sql in the SQL editor (file in repo).';
END $$;
