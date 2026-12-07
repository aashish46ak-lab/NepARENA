-- Non-destructive extension of the existing organizer/account project.
BEGIN;
CREATE TABLE public.forms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
 title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150), description text NOT NULL DEFAULT '' CHECK (char_length(description)<=3000),
 event_name text NOT NULL DEFAULT '' CHECK (char_length(event_name)<=150), cover_image text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','closed')),
 start_date timestamptz, end_date timestamptz, max_registrations integer CHECK (max_registrations BETWEEN 1 AND 100000),
 settings jsonb NOT NULL, fields jsonb NOT NULL CHECK (jsonb_typeof(fields)='array' AND jsonb_array_length(fields) BETWEEN 1 AND 50),
 registration_count integer NOT NULL DEFAULT 0 CHECK (registration_count>=0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (end_date IS NULL OR start_date IS NULL OR end_date>start_date)
);
GRANT SELECT ON public.forms TO anon, authenticated;
GRANT ALL ON public.forms TO service_role;
ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
-- This helper deliberately has no platform-wide bypass: forms belong to their organizer.
CREATE FUNCTION public.can_manage_registration_forms(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND (EXISTS(SELECT 1 FROM public.organizers WHERE id=p_org AND owner_user_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.organizer_members WHERE organizer_id=p_org AND user_id=auth.uid() AND role IN ('owner','admin','moderator')));
$$;
REVOKE ALL ON FUNCTION public.can_manage_registration_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_registration_forms(uuid) TO authenticated,service_role;
CREATE POLICY forms_published ON public.forms FOR SELECT TO anon, authenticated USING(status IN ('active','closed'));
CREATE POLICY forms_own_drafts ON public.forms FOR SELECT TO authenticated USING(status='draft' AND public.can_manage_registration_forms(organizer_id));
CREATE INDEX forms_organizer_idx ON public.forms(organizer_id,created_at DESC);
CREATE INDEX forms_active_idx ON public.forms(status,end_date);
CREATE TABLE public.form_fields (
 id uuid PRIMARY KEY, form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
 field_type text NOT NULL, label text NOT NULL, placeholder text, description text, required boolean NOT NULL DEFAULT false,
 options jsonb NOT NULL DEFAULT '[]', validation_rules jsonb NOT NULL DEFAULT '{}', display_order integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.form_fields TO anon, authenticated;
GRANT ALL ON public.form_fields TO service_role;
ALTER TABLE public.form_fields ENABLE ROW LEVEL SECURITY;
CREATE POLICY fields_read ON public.form_fields FOR SELECT TO anon,authenticated USING(EXISTS(SELECT 1 FROM public.forms WHERE id=form_id));
CREATE INDEX form_fields_form_idx ON public.form_fields(form_id,display_order);
CREATE TABLE public.form_submissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
 user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, user_email text NOT NULL CHECK(char_length(user_email)<=255),
 submission_data jsonb NOT NULL CHECK(jsonb_typeof(submission_data)='object'), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 submitted_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, DELETE ON public.form_submissions TO authenticated;
GRANT UPDATE(status) ON public.form_submissions TO authenticated;
GRANT ALL ON public.form_submissions TO service_role;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.can_manage_form(p_form uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT public.can_manage_registration_forms(organizer_id) FROM public.forms WHERE id=p_form;
$$;
REVOKE ALL ON FUNCTION public.can_manage_form(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_form(uuid) TO authenticated,service_role;
CREATE POLICY submissions_read ON public.form_submissions FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.can_manage_form(form_id));
CREATE POLICY submissions_update ON public.form_submissions FOR UPDATE TO authenticated USING(public.can_manage_form(form_id)) WITH CHECK(public.can_manage_form(form_id));
CREATE POLICY submissions_delete ON public.form_submissions FOR DELETE TO authenticated USING(public.can_manage_form(form_id));
CREATE INDEX form_submissions_form_idx ON public.form_submissions(form_id,submitted_at DESC);
CREATE INDEX form_submissions_user_idx ON public.form_submissions(user_id);
CREATE INDEX form_submissions_email_idx ON public.form_submissions(form_id,lower(user_email));
CREATE FUNCTION public.validate_registration_fields(p_fields jsonb) RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
DECLARE f jsonb; ids text[] := '{}'; t text;
BEGIN
 IF jsonb_typeof(p_fields) IS DISTINCT FROM 'array' OR jsonb_array_length(p_fields) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Add between 1 and 50 fields'; END IF;
 FOR f IN SELECT value FROM jsonb_array_elements(p_fields) LOOP
  PERFORM (f->>'id')::uuid;
  IF f->>'id'=ANY(ids) THEN RAISE EXCEPTION 'Duplicate field'; END IF; ids:=array_append(ids,f->>'id');
  t:=f->>'field_type';
  IF t IS NULL OR t NOT IN ('short_text','long_text','number','email','phone','select','radio','checkboxes','date','file','image','url','yes_no','heading','info') THEN RAISE EXCEPTION 'Invalid field type'; END IF;
  IF char_length(trim(coalesce(f->>'label',''))) NOT BETWEEN 1 AND 150 OR char_length(coalesce(f->>'description',''))>1000 OR char_length(coalesce(f->>'placeholder',''))>200 OR char_length(coalesce(f->>'default_value',''))>10000 THEN RAISE EXCEPTION 'Invalid field text'; END IF;
  IF jsonb_typeof(f->'required') IS DISTINCT FROM 'boolean' OR jsonb_typeof(f->'visible') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid field flags'; END IF;
  IF jsonb_typeof(f->'options') IS DISTINCT FROM 'array' OR jsonb_array_length(f->'options')>100 THEN RAISE EXCEPTION 'Invalid options'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(f->'options') o WHERE jsonb_typeof(o)<>'string' OR char_length(o#>>'{}') NOT BETWEEN 1 AND 150) THEN RAISE EXCEPTION 'Invalid option'; END IF;
  IF t IN ('select','radio','checkboxes') AND jsonb_array_length(f->'options')=0 THEN RAISE EXCEPTION 'Add options'; END IF;
  IF (f->>'min_length')::integer<0 OR (f->>'min_length')::integer>10000 OR (f->>'max_length')::integer NOT BETWEEN 1 AND 10000 OR (f->>'min_length')::integer>(f->>'max_length')::integer OR (f->>'min_number')::numeric>(f->>'max_number')::numeric THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
 END LOOP;
END; $$;
REVOKE ALL ON FUNCTION public.validate_registration_fields(jsonb) FROM PUBLIC;
CREATE FUNCTION public.save_registration_form(p_form jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE fid uuid:=(p_form->>'id')::uuid; oid uuid:=(p_form->>'organizer_id')::uuid; old_oid uuid; f jsonb; n integer:=0;
BEGIN
 IF NOT public.can_manage_registration_forms(oid) THEN RAISE EXCEPTION 'Not authorized'; END IF;
 SELECT organizer_id INTO old_oid FROM public.forms WHERE id=fid FOR UPDATE;
 IF old_oid IS NOT NULL AND old_oid<>oid THEN RAISE EXCEPTION 'Cannot move a form to another organizer'; END IF;
 PERFORM public.validate_registration_fields(p_form->'fields');
 IF char_length(coalesce(p_form->>'cover_image',''))>2000 OR (coalesce(p_form->>'cover_image','')<>'' AND p_form->>'cover_image' !~ '^https://') THEN RAISE EXCEPTION 'Invalid cover image'; END IF;
 IF jsonb_typeof(p_form->'settings'->'login_required') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_form->'settings'->'multiple_submissions') IS DISTINCT FROM 'boolean' OR char_length(trim(coalesce(p_form->'settings'->>'success_message',''))) NOT BETWEEN 1 AND 1000 OR char_length(trim(coalesce(p_form->'settings'->>'submit_text',''))) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Invalid form settings'; END IF;
 INSERT INTO public.forms(id,organizer_id,title,description,event_name,cover_image,status,start_date,end_date,max_registrations,settings,fields)
 VALUES(fid,oid,trim(p_form->>'title'),p_form->>'description',p_form->>'event_name',coalesce(p_form->>'cover_image',''),p_form->>'status',(p_form->>'start_date')::timestamptz,(p_form->>'end_date')::timestamptz,(p_form->>'max_registrations')::integer,p_form->'settings',p_form->'fields')
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,event_name=excluded.event_name,cover_image=excluded.cover_image,status=excluded.status,start_date=excluded.start_date,end_date=excluded.end_date,max_registrations=excluded.max_registrations,settings=excluded.settings,fields=excluded.fields,updated_at=now();
 DELETE FROM public.form_fields WHERE form_id=fid;
 FOR f IN SELECT value FROM jsonb_array_elements(p_form->'fields') LOOP
 INSERT INTO public.form_fields(id,form_id,field_type,label,placeholder,description,required,options,validation_rules,display_order) VALUES((f->>'id')::uuid,fid,f->>'field_type',f->>'label',f->>'placeholder',f->>'description',(f->>'required')::boolean,f->'options',f-'id'-'label'-'field_type'-'placeholder'-'description'-'required'-'options',n); n:=n+1;
 END LOOP;
 RETURN fid;
END; $$;
REVOKE ALL ON FUNCTION public.save_registration_form(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_registration_form(jsonb) TO authenticated;
CREATE FUNCTION public.submit_registration_form(p_form_id uuid,p_answers jsonb,p_email text DEFAULT '') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE frm public.forms; f jsonb; v jsonb; s text; email text; sid uuid; num numeric; choice jsonb;
BEGIN
 SELECT * INTO frm FROM public.forms WHERE id=p_form_id FOR UPDATE;
 IF NOT FOUND OR frm.status<>'active' OR (frm.start_date IS NOT NULL AND now()<frm.start_date) OR (frm.end_date IS NOT NULL AND now()>=frm.end_date) OR (frm.max_registrations IS NOT NULL AND frm.registration_count>=frm.max_registrations) THEN RAISE EXCEPTION 'Registration is closed'; END IF;
 IF (frm.settings->>'login_required')::boolean AND auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in to register'; END IF;
 email:=lower(trim(CASE WHEN auth.uid() IS NOT NULL THEN auth.jwt()->>'email' ELSE p_email END));
 IF email IS NULL OR char_length(email)>255 OR email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Valid email required'; END IF;
 IF NOT (frm.settings->>'multiple_submissions')::boolean AND EXISTS(SELECT 1 FROM public.form_submissions WHERE form_id=p_form_id AND (lower(user_email)=email OR (auth.uid() IS NOT NULL AND user_id=auth.uid()))) THEN RAISE EXCEPTION 'You have already registered'; END IF;
 IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text)>600000 THEN RAISE EXCEPTION 'Invalid answers'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_answers) k WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(frm.fields) f WHERE f->>'id'=k AND (f->>'visible')::boolean AND f->>'field_type' NOT IN ('heading','info'))) THEN RAISE EXCEPTION 'Unknown field'; END IF;
 FOR f IN SELECT value FROM jsonb_array_elements(frm.fields) LOOP
  IF NOT (f->>'visible')::boolean OR f->>'field_type' IN ('heading','info') THEN CONTINUE; END IF;
  v:=p_answers->(f->>'id'); s:=v#>>'{}';
  IF v IS NULL OR v='null'::jsonb OR s='' OR v='[]'::jsonb THEN
   IF (f->>'required')::boolean THEN RAISE EXCEPTION '% is required',f->>'label'; END IF; CONTINUE;
  END IF;
  IF f->>'field_type'='number' THEN
   IF jsonb_typeof(v)<>'number' THEN RAISE EXCEPTION 'Invalid number'; END IF; num:=s::numeric;
   IF num<(f->>'min_number')::numeric OR num>(f->>'max_number')::numeric THEN RAISE EXCEPTION 'Number outside allowed range'; END IF;
  ELSIF f->>'field_type'='yes_no' THEN
   IF jsonb_typeof(v)<>'boolean' THEN RAISE EXCEPTION 'Invalid yes/no answer'; END IF;
  ELSIF f->>'field_type'='checkboxes' THEN
   IF jsonb_typeof(v)<>'array' OR jsonb_array_length(v)>100 THEN RAISE EXCEPTION 'Invalid selections'; END IF;
   FOR choice IN SELECT value FROM jsonb_array_elements(v) LOOP IF NOT (f->'options' @> jsonb_build_array(choice)) THEN RAISE EXCEPTION 'Invalid option'; END IF; END LOOP;
  ELSE
   IF jsonb_typeof(v)<>'string' OR char_length(s)>coalesce((f->>'max_length')::integer,10000) OR char_length(s)<coalesce((f->>'min_length')::integer,0) THEN RAISE EXCEPTION 'Invalid answer length'; END IF;
   IF f->>'field_type'='email' AND (char_length(s)>255 OR s !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN RAISE EXCEPTION 'Invalid email'; END IF;
   IF f->>'field_type'='phone' AND s !~ '^\+?[0-9 ()-]{7,25}$' THEN RAISE EXCEPTION 'Invalid phone'; END IF;
   IF f->>'field_type'='url' AND s !~ '^https?://[^[:space:]]+$' THEN RAISE EXCEPTION 'Invalid URL'; END IF;
   IF f->>'field_type'='date' THEN IF s !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Invalid date'; END IF; PERFORM s::date; END IF;
   IF f->>'field_type' IN ('select','radio') AND NOT (f->'options' @> jsonb_build_array(s)) THEN RAISE EXCEPTION 'Invalid option'; END IF;
   IF f->>'field_type' IN ('file','image') THEN
    IF auth.uid() IS NULL OR s !~ ('^'||auth.uid()::text||'/'||p_form_id::text||'/[a-z0-9-]+\.(pdf|png|jpg|jpeg|webp)$') OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='form-uploads' AND name=s AND (metadata->>'size')::bigint<=5242880 AND metadata->>'mimetype' IN ('application/pdf','image/png','image/jpeg','image/webp')) THEN RAISE EXCEPTION 'Invalid attachment'; END IF;
    IF f->>'field_type'='image' AND s ~ '\.pdf$' THEN RAISE EXCEPTION 'Image required'; END IF;
   END IF;
  END IF;
 END LOOP;
 INSERT INTO public.form_submissions(form_id,user_id,user_email,submission_data) VALUES(p_form_id,auth.uid(),email,p_answers) RETURNING id INTO sid;
 UPDATE public.forms SET registration_count=registration_count+1 WHERE id=p_form_id;
 RETURN sid;
END; $$;
REVOKE ALL ON FUNCTION public.submit_registration_form(uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_registration_form(uuid,jsonb,text) TO anon,authenticated;
CREATE FUNCTION public.decrement_form_registrations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN UPDATE public.forms SET registration_count=greatest(0,registration_count-1) WHERE id=old.form_id; RETURN old; END; $$;
REVOKE ALL ON FUNCTION public.decrement_form_registrations() FROM PUBLIC;
CREATE TRIGGER decrement_form_registration AFTER DELETE ON public.form_submissions FOR EACH ROW EXECUTE FUNCTION public.decrement_form_registrations();
GRANT DELETE ON public.forms TO authenticated;
CREATE POLICY forms_delete ON public.forms FOR DELETE TO authenticated USING(public.can_manage_registration_forms(organizer_id));
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('form-uploads','form-uploads',false,5242880,ARRAY['application/pdf','image/png','image/jpeg','image/webp']) ON CONFLICT(id) DO NOTHING;
CREATE POLICY form_upload_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='form-uploads' AND (storage.foldername(name))[1]=auth.uid()::text AND EXISTS(SELECT 1 FROM public.forms WHERE id::text=(storage.foldername(name))[2] AND status='active' AND (end_date IS NULL OR end_date>now()) AND (max_registrations IS NULL OR registration_count<max_registrations)));
CREATE POLICY form_upload_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='form-uploads' AND ((storage.foldername(name))[1]=auth.uid()::text OR EXISTS(SELECT 1 FROM public.form_submissions s WHERE public.can_manage_form(s.form_id) AND EXISTS(SELECT 1 FROM jsonb_each_text(s.submission_data) a WHERE a.value=storage.objects.name))));
COMMIT;
