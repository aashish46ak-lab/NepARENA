import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { isFormOpen, type RegistrationForm, type Answers } from "@/lib/forms-schema";
import { submitForm } from "@/lib/forms";
import { FormFields } from "./FormFields";
import { CheckCircle2, Loader2 } from "lucide-react";
import { z } from "zod";
export function PublicFormPage({ form, unavailable }: { form: RegistrationForm | null; unavailable: boolean }) {
 const { user, loading } = useAuth();
 const [answers, setAnswers] = useState<Answers>(() => Object.fromEntries((form?.fields ?? []).filter(f => f.default_value && !["file","image","yes_no","checkboxes","heading","info"].includes(f.field_type)).map(f => [f.id, f.default_value])));
 const [email, setEmail] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [success, setSuccess] = useState("");
 if (!form) return <PageShell force="platform"><div className="mx-auto max-w-2xl px-4 py-16"><h1 className="text-xl font-bold">{unavailable ? "Form temporarily unavailable" : "Form not found"}</h1><Button asChild variant="secondary" className="mt-4"><Link to="/">Back home</Link></Button></div></PageShell>;
 const open = isFormOpen(form);
 return <PageShell force="platform"><main className="mx-auto max-w-2xl px-4 py-8 pb-28">
 {form.cover_image && <img src={form.cover_image} alt={form.event_name || form.title} className="mb-6 aspect-[2/1] w-full rounded-lg object-cover" />}
 <div className="mb-5 flex items-center gap-3">{form.organizer?.logo_url && <img src={form.organizer.logo_url} alt="" className="h-12 w-12 rounded-lg object-cover" />}{form.organizer && <Link to="/o/$slug" params={{ slug: form.organizer.slug }} className="text-sm font-medium">{form.organizer.name}</Link>}</div>
 <h1 className="text-2xl font-bold break-words">{form.title}</h1>{form.event_name && <p className="mt-1 text-sm text-primary">{form.event_name}</p>}<p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground break-words">{form.description}</p>
 <div className="my-5 flex flex-wrap gap-3 border-y border-border py-3 text-xs text-muted-foreground"><span>{open ? "Registration open" : "Registration closed"}</span>{form.end_date && <span>Deadline: {new Date(form.end_date).toLocaleString()}</span>}{form.max_registrations && <span>{Math.max(0,form.max_registrations-(form.registration_count ?? 0))} places left</span>}</div>
 {success ? <div role="status" className="space-y-3 py-8"><CheckCircle2 className="h-10 w-10 text-primary" /><h2 className="text-lg font-semibold">{form.settings.success_message}</h2><p className="text-xs text-muted-foreground">Registration ID: {success}</p><Button asChild variant="secondary"><Link to="/">Back home</Link></Button></div> : !open ? <p className="text-muted-foreground">This form is not accepting registrations.</p> : loading ? <Loader2 className="animate-spin" /> : form.settings.login_required && !user ? <Button asChild><Link to="/auth">Sign in to register</Link></Button> : <form className="space-y-6" onSubmit={async e => { e.preventDefault(); if (busy) return; setError(""); setBusy(true); try { const validEmail = z.string().trim().email().max(255).parse(user?.email || email); setSuccess(await submitForm(form, answers, validEmail)); } catch (err) { setError(err instanceof Error ? err.message : "Registration failed. Try again."); } finally { setBusy(false); } }}>
 <div><label htmlFor="registration-email" className="mb-2 block text-sm font-medium">{user ? "Account email" : "Email"}</label><Input id="registration-email" type="email" maxLength={255} required readOnly={!!user} value={user?.email || email} onChange={e => setEmail(e.target.value)} /></div>
 <FormFields fields={form.fields} answers={answers} onChange={setAnswers} formId={form.id} />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button type="submit" disabled={busy} className="w-full">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{busy ? "Sending…" : form.settings.submit_text}</Button>
 </form>}
 </main></PageShell>;
}
