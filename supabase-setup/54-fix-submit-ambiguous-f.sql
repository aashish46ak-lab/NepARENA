-- Fix: column reference "f" is ambiguous in submit_registration_form
-- Cause: DECLARE f jsonb conflicted with SQL alias f in jsonb_array_elements(... ) f
-- Safe / idempotent: replaces the function body with uniquely named variables.

CREATE OR REPLACE FUNCTION public.submit_registration_form(
  p_form_id uuid,
  p_answers jsonb,
  p_email text DEFAULT ''
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  form_row public.forms;
  field_elem jsonb;
  answer_val jsonb;
  answer_text text;
  user_email text;
  submission_id uuid;
  num_val numeric;
  choice_elem jsonb;
BEGIN
  SELECT * INTO form_row
  FROM public.forms
  WHERE id = p_form_id
  FOR UPDATE;

  IF NOT FOUND
     OR form_row.status <> 'active'
     OR (form_row.start_date IS NOT NULL AND now() < form_row.start_date)
     OR (form_row.end_date IS NOT NULL AND now() >= form_row.end_date)
     OR (form_row.max_registrations IS NOT NULL AND form_row.registration_count >= form_row.max_registrations)
  THEN
    RAISE EXCEPTION 'Registration is closed';
  END IF;

  IF (form_row.settings->>'login_required')::boolean AND auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in to register';
  END IF;

  user_email := lower(trim(
    CASE
      WHEN auth.uid() IS NOT NULL THEN coalesce(auth.jwt()->>'email', p_email)
      ELSE p_email
    END
  ));

  IF user_email IS NULL
     OR char_length(user_email) > 255
     OR user_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  THEN
    RAISE EXCEPTION 'Valid email required';
  END IF;

  IF NOT (form_row.settings->>'multiple_submissions')::boolean
     AND EXISTS (
       SELECT 1
       FROM public.form_submissions fs
       WHERE fs.form_id = p_form_id
         AND (
           lower(fs.user_email) = user_email
           OR (auth.uid() IS NOT NULL AND fs.user_id = auth.uid())
         )
     )
  THEN
    RAISE EXCEPTION 'You have already registered';
  END IF;

  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object'
     OR octet_length(p_answers::text) > 600000
  THEN
    RAISE EXCEPTION 'Invalid answers';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_object_keys(p_answers) AS key_name
    WHERE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(form_row.fields) AS field_row
      WHERE field_row->>'id' = key_name
        AND (field_row->>'visible')::boolean
        AND field_row->>'field_type' NOT IN ('heading', 'info')
    )
  ) THEN
    RAISE EXCEPTION 'Unknown field';
  END IF;

  FOR field_elem IN
    SELECT value FROM jsonb_array_elements(form_row.fields)
  LOOP
    IF NOT (field_elem->>'visible')::boolean
       OR field_elem->>'field_type' IN ('heading', 'info')
    THEN
      CONTINUE;
    END IF;

    answer_val := p_answers -> (field_elem->>'id');
    answer_text := answer_val #>> '{}';

    IF answer_val IS NULL
       OR answer_val = 'null'::jsonb
       OR answer_text = ''
       OR answer_val = '[]'::jsonb
    THEN
      IF (field_elem->>'required')::boolean THEN
        RAISE EXCEPTION '% is required', field_elem->>'label';
      END IF;
      CONTINUE;
    END IF;

    IF field_elem->>'field_type' = 'number' THEN
      IF jsonb_typeof(answer_val) <> 'number' THEN
        RAISE EXCEPTION 'Invalid number';
      END IF;
      num_val := answer_text::numeric;
      IF (field_elem->>'min_number') IS NOT NULL
         AND field_elem->>'min_number' <> ''
         AND num_val < (field_elem->>'min_number')::numeric
      THEN
        RAISE EXCEPTION 'Number outside allowed range';
      END IF;
      IF (field_elem->>'max_number') IS NOT NULL
         AND field_elem->>'max_number' <> ''
         AND num_val > (field_elem->>'max_number')::numeric
      THEN
        RAISE EXCEPTION 'Number outside allowed range';
      END IF;

    ELSIF field_elem->>'field_type' = 'yes_no' THEN
      IF jsonb_typeof(answer_val) <> 'boolean' THEN
        RAISE EXCEPTION 'Invalid yes/no answer';
      END IF;

    ELSIF field_elem->>'field_type' = 'checkboxes' THEN
      IF jsonb_typeof(answer_val) <> 'array' OR jsonb_array_length(answer_val) > 100 THEN
        RAISE EXCEPTION 'Invalid selections';
      END IF;
      FOR choice_elem IN SELECT value FROM jsonb_array_elements(answer_val)
      LOOP
        IF NOT (field_elem->'options' @> jsonb_build_array(choice_elem)) THEN
          RAISE EXCEPTION 'Invalid option';
        END IF;
      END LOOP;

    ELSE
      IF jsonb_typeof(answer_val) <> 'string'
         OR char_length(answer_text) > coalesce(nullif(field_elem->>'max_length','')::integer, 10000)
         OR char_length(answer_text) < coalesce(nullif(field_elem->>'min_length','')::integer, 0)
      THEN
        RAISE EXCEPTION 'Invalid answer length';
      END IF;

      IF field_elem->>'field_type' = 'email'
         AND (char_length(answer_text) > 255
              OR answer_text !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
      THEN
        RAISE EXCEPTION 'Invalid email';
      END IF;

      IF field_elem->>'field_type' = 'phone'
         AND answer_text !~ '^\+?[0-9 ()-]{7,25}$'
      THEN
        RAISE EXCEPTION 'Invalid phone';
      END IF;

      IF field_elem->>'field_type' = 'url'
         AND answer_text !~ '^https?://[^[:space:]]+$'
      THEN
        RAISE EXCEPTION 'Invalid URL';
      END IF;

      IF field_elem->>'field_type' = 'date' THEN
        IF answer_text !~ '^\d{4}-\d{2}-\d{2}$' THEN
          RAISE EXCEPTION 'Invalid date';
        END IF;
        PERFORM answer_text::date;
      END IF;

      IF field_elem->>'field_type' IN ('select', 'radio')
         AND NOT (field_elem->'options' @> jsonb_build_array(answer_text))
      THEN
        RAISE EXCEPTION 'Invalid option';
      END IF;

      IF field_elem->>'field_type' IN ('file', 'image') THEN
        IF auth.uid() IS NULL
           OR answer_text !~ ('^' || auth.uid()::text || '/' || p_form_id::text || '/[a-z0-9-]+\.(pdf|png|jpg|jpeg|webp)$')
           OR NOT EXISTS (
             SELECT 1
             FROM storage.objects so
             WHERE so.bucket_id = 'form-uploads'
               AND so.name = answer_text
               AND coalesce((so.metadata->>'size')::bigint, 0) <= 5242880
               AND so.metadata->>'mimetype' IN (
                 'application/pdf', 'image/png', 'image/jpeg', 'image/webp'
               )
           )
        THEN
          RAISE EXCEPTION 'Invalid attachment';
        END IF;
        IF field_elem->>'field_type' = 'image' AND answer_text ~ '\.pdf$' THEN
          RAISE EXCEPTION 'Image required';
        END IF;
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data)
  VALUES (p_form_id, auth.uid(), user_email, p_answers)
  RETURNING id INTO submission_id;

  UPDATE public.forms
  SET registration_count = registration_count + 1
  WHERE id = p_form_id;

  RETURN submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_registration_form(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_registration_form(uuid, jsonb, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_registration_fields(p_fields jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  field_elem jsonb;
  ids text[] := '{}';
  t text;
  min_len integer;
  max_len integer;
  min_num numeric;
  max_num numeric;
BEGIN
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_fields) NOT BETWEEN 1 AND 50
  THEN
    RAISE EXCEPTION 'Add between 1 and 50 fields';
  END IF;

  FOR field_elem IN SELECT value FROM jsonb_array_elements(p_fields)
  LOOP
    PERFORM (field_elem->>'id')::uuid;
    IF field_elem->>'id' = ANY (ids) THEN
      RAISE EXCEPTION 'Duplicate field';
    END IF;
    ids := array_append(ids, field_elem->>'id');
    t := field_elem->>'field_type';
    IF t IS NULL OR t NOT IN (
      'short_text','long_text','number','email','phone','select','radio','checkboxes',
      'date','file','image','url','yes_no','heading','info'
    ) THEN
      RAISE EXCEPTION 'Invalid field type';
    END IF;
    IF char_length(trim(coalesce(field_elem->>'label',''))) NOT BETWEEN 1 AND 150
       OR char_length(coalesce(field_elem->>'description','')) > 1000
       OR char_length(coalesce(field_elem->>'placeholder','')) > 200
       OR char_length(coalesce(field_elem->>'default_value','')) > 10000
    THEN
      RAISE EXCEPTION 'Invalid field text';
    END IF;
    IF jsonb_typeof(field_elem->'required') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(field_elem->'visible') IS DISTINCT FROM 'boolean'
    THEN
      RAISE EXCEPTION 'Invalid field flags';
    END IF;
    IF jsonb_typeof(field_elem->'options') IS DISTINCT FROM 'array'
       OR jsonb_array_length(field_elem->'options') > 100
    THEN
      RAISE EXCEPTION 'Invalid options';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements(field_elem->'options') AS opt
      WHERE jsonb_typeof(opt) <> 'string'
         OR char_length(opt #>> '{}') NOT BETWEEN 1 AND 150
    ) THEN
      RAISE EXCEPTION 'Invalid option';
    END IF;
    IF t IN ('select','radio','checkboxes') AND jsonb_array_length(field_elem->'options') = 0 THEN
      RAISE EXCEPTION 'Add options';
    END IF;
    min_len := nullif(trim(coalesce(field_elem->>'min_length','')),'')::integer;
    max_len := nullif(trim(coalesce(field_elem->>'max_length','')),'')::integer;
    min_num := nullif(trim(coalesce(field_elem->>'min_number','')),'')::numeric;
    max_num := nullif(trim(coalesce(field_elem->>'max_number','')),'')::numeric;
    IF min_len IS NOT NULL AND (min_len < 0 OR min_len > 10000) THEN
      RAISE EXCEPTION 'Invalid validation limits';
    END IF;
    IF max_len IS NOT NULL AND max_len NOT BETWEEN 1 AND 10000 THEN
      RAISE EXCEPTION 'Invalid validation limits';
    END IF;
    IF min_len IS NOT NULL AND max_len IS NOT NULL AND min_len > max_len THEN
      RAISE EXCEPTION 'Invalid validation limits';
    END IF;
    IF min_num IS NOT NULL AND max_num IS NOT NULL AND min_num > max_num THEN
      RAISE EXCEPTION 'Invalid validation limits';
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_registration_fields(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_registration_fields(jsonb) TO authenticated, service_role;
