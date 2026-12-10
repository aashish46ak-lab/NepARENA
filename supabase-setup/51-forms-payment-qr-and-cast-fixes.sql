-- Migration: payment QR + fee columns, safe empty-string casts, storage policies
-- Safe when 50 was never applied: creates forms if missing.
BEGIN;

CREATE TABLE IF NOT EXISTS public.forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 3000),
  event_name text NOT NULL DEFAULT '' CHECK (char_length(event_name) <= 150),
  cover_image text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  start_date timestamptz,
  end_date timestamptz,
  max_registrations integer CHECK (max_registrations BETWEEN 1 AND 100000),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fields) = 'array'),
  registration_count integer NOT NULL DEFAULT 0 CHECK (registration_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date > start_date)
);

ALTER TABLE public.forms
  ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'forms_registration_fee_check') THEN
    ALTER TABLE public.forms ADD CONSTRAINT forms_registration_fee_check CHECK (registration_fee >= 0);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.validate_registration_fields(p_fields jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE f jsonb; ids text[] := '{}'; t text;
  min_len integer; max_len integer; min_num numeric; max_num numeric;
BEGIN
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'array' OR jsonb_array_length(p_fields) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Add between 1 and 50 fields';
  END IF;
  FOR f IN SELECT value FROM jsonb_array_elements(p_fields) LOOP
    PERFORM (f->>'id')::uuid;
    IF f->>'id' = ANY (ids) THEN RAISE EXCEPTION 'Duplicate field'; END IF;
    ids := array_append(ids, f->>'id');
    t := f->>'field_type';
    IF t IS NULL OR t NOT IN ('short_text','long_text','number','email','phone','select','radio','checkboxes','date','file','image','url','yes_no','heading','info') THEN
      RAISE EXCEPTION 'Invalid field type';
    END IF;
    IF char_length(trim(coalesce(f->>'label',''))) NOT BETWEEN 1 AND 150
       OR char_length(coalesce(f->>'description','')) > 1000
       OR char_length(coalesce(f->>'placeholder','')) > 200
       OR char_length(coalesce(f->>'default_value','')) > 10000 THEN
      RAISE EXCEPTION 'Invalid field text';
    END IF;
    IF jsonb_typeof(f->'required') IS DISTINCT FROM 'boolean' OR jsonb_typeof(f->'visible') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Invalid field flags';
    END IF;
    IF jsonb_typeof(f->'options') IS DISTINCT FROM 'array' OR jsonb_array_length(f->'options') > 100 THEN
      RAISE EXCEPTION 'Invalid options';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(f->'options') o WHERE jsonb_typeof(o) <> 'string' OR char_length(o#>>'{}') NOT BETWEEN 1 AND 150) THEN
      RAISE EXCEPTION 'Invalid option';
    END IF;
    IF t IN ('select','radio','checkboxes') AND jsonb_array_length(f->'options') = 0 THEN
      RAISE EXCEPTION 'Add options';
    END IF;
    min_len := nullif(trim(coalesce(f->>'min_length','')),'')::integer;
    max_len := nullif(trim(coalesce(f->>'max_length','')),'')::integer;
    min_num := nullif(trim(coalesce(f->>'min_number','')),'')::numeric;
    max_num := nullif(trim(coalesce(f->>'max_number','')),'')::numeric;
    IF min_len IS NOT NULL AND (min_len < 0 OR min_len > 10000) THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
    IF max_len IS NOT NULL AND max_len NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
    IF min_len IS NOT NULL AND max_len IS NOT NULL AND min_len > max_len THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
    IF min_num IS NOT NULL AND max_num IS NOT NULL AND min_num > max_num THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
  END LOOP;
END; $$;

CREATE OR REPLACE FUNCTION public.can_manage_registration_forms(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.organizers WHERE id = p_org AND owner_user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.organizer_members WHERE organizer_id = p_org AND user_id = auth.uid() AND role IN ('owner','admin','moderator'))
  );
$$;
REVOKE ALL ON FUNCTION public.can_manage_registration_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_registration_forms(uuid) TO authenticated, service_role;

-- Keep p_form_id consistent with migrations 50, 57, and 59. PostgreSQL rejects
-- CREATE OR REPLACE if the existing function's input parameter is renamed.
CREATE OR REPLACE FUNCTION public.can_manage_form(p_form_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forms f
    WHERE f.id = p_form_id
      AND public.can_manage_registration_forms(f.organizer_id)
  );
$$;
REVOKE ALL ON FUNCTION public.can_manage_form(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_form(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.save_registration_form(p_form jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  fid uuid := (p_form->>'id')::uuid; oid uuid := (p_form->>'organizer_id')::uuid;
  old_oid uuid; f jsonb; n integer := 0;
  v_start timestamptz; v_end timestamptz; v_max integer; v_fee numeric(10,2); v_qr text; v_cover text;
BEGIN
  IF NOT public.can_manage_registration_forms(oid) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT organizer_id INTO old_oid FROM public.forms WHERE id = fid FOR UPDATE;
  IF old_oid IS NOT NULL AND old_oid <> oid THEN RAISE EXCEPTION 'Cannot move a form to another organizer'; END IF;
  PERFORM public.validate_registration_fields(p_form->'fields');
  v_cover := coalesce(p_form->>'cover_image','');
  IF char_length(v_cover) > 2000 OR (v_cover <> '' AND v_cover !~ '^https://') THEN RAISE EXCEPTION 'Invalid cover image'; END IF;
  v_qr := coalesce(p_form->>'payment_qr_url','');
  IF char_length(v_qr) > 2000 OR (v_qr <> '' AND v_qr !~ '^https://') THEN RAISE EXCEPTION 'Invalid payment QR URL'; END IF;
  IF jsonb_typeof(p_form->'settings'->'login_required') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_form->'settings'->'multiple_submissions') IS DISTINCT FROM 'boolean'
     OR char_length(trim(coalesce(p_form->'settings'->>'success_message',''))) NOT BETWEEN 1 AND 1000
     OR char_length(trim(coalesce(p_form->'settings'->>'submit_text',''))) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Invalid form settings';
  END IF;
  v_start := nullif(trim(coalesce(p_form->>'start_date','')),'')::timestamptz;
  v_end := nullif(trim(coalesce(p_form->>'end_date','')),'')::timestamptz;
  v_max := nullif(trim(coalesce(p_form->>'max_registrations','')),'')::integer;
  v_fee := coalesce(nullif(trim(coalesce(p_form->>'registration_fee','')),'')::numeric, 0);
  IF v_fee < 0 THEN RAISE EXCEPTION 'Registration fee must be >= 0'; END IF;
  INSERT INTO public.forms (id, organizer_id, title, description, event_name, cover_image, payment_qr_url, registration_fee, status, start_date, end_date, max_registrations, settings, fields)
  VALUES (fid, oid, trim(p_form->>'title'), coalesce(p_form->>'description',''), coalesce(p_form->>'event_name',''), v_cover, v_qr, v_fee, p_form->>'status', v_start, v_end, v_max, p_form->'settings', p_form->'fields')
  ON CONFLICT (id) DO UPDATE SET
    title=excluded.title, description=excluded.description, event_name=excluded.event_name, cover_image=excluded.cover_image,
    payment_qr_url=excluded.payment_qr_url, registration_fee=excluded.registration_fee, status=excluded.status,
    start_date=excluded.start_date, end_date=excluded.end_date, max_registrations=excluded.max_registrations,
    settings=excluded.settings, fields=excluded.fields, updated_at=now();
  DELETE FROM public.form_fields WHERE form_id = fid;
  FOR f IN SELECT value FROM jsonb_array_elements(p_form->'fields') LOOP
    INSERT INTO public.form_fields (id, form_id, field_type, label, placeholder, description, required, options, validation_rules, display_order)
    VALUES ((f->>'id')::uuid, fid, f->>'field_type', f->>'label', f->>'placeholder', f->>'description', (f->>'required')::boolean, f->'options', f-'id'-'label'-'field_type'-'placeholder'-'description'-'required'-'options'-'visible', n);
    n := n + 1;
  END LOOP;
  RETURN fid;
END; $$;
REVOKE ALL ON FUNCTION public.save_registration_form(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_registration_form(jsonb) TO authenticated;

DROP POLICY IF EXISTS form_upload_read ON storage.objects;
CREATE POLICY form_upload_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'form-uploads' AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR EXISTS (SELECT 1 FROM public.forms frm WHERE frm.id::text = (storage.foldername(name))[2] AND public.can_manage_registration_forms(frm.organizer_id))
    OR EXISTS (SELECT 1 FROM public.form_submissions s WHERE public.can_manage_form(s.form_id) AND EXISTS (SELECT 1 FROM jsonb_each_text(s.submission_data) a WHERE a.value = storage.objects.name))
  )
);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('uploads', 'uploads', true, 5242880, ARRAY['image/png','image/jpeg','image/webp','image/gif'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = COALESCE(storage.buckets.file_size_limit, 5242880);

DROP POLICY IF EXISTS uploads_public_read ON storage.objects;
CREATE POLICY uploads_public_read ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'uploads');
DROP POLICY IF EXISTS uploads_auth_insert ON storage.objects;
CREATE POLICY uploads_auth_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'uploads' AND (storage.foldername(name))[1] = 'forms');
DROP POLICY IF EXISTS uploads_auth_update ON storage.objects;
CREATE POLICY uploads_auth_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'uploads' AND (storage.foldername(name))[1] = 'forms');

COMMIT;
