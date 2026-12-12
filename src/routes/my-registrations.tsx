import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, ExternalLink } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { PlatformTopBar } from "@/components/PlatformTopBar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { listMyRegistrations } from "@/lib/forms";
import { buildSeoHead } from "@/lib/seo";

export const Route = createFileRoute("/my-registrations")({
  head: () =>
    buildSeoHead({
      title: "My Registrations — NepARENA",
      description: "Track your tournament form submissions and payment status.",
      path: "/my-registrations",
    }),
  component: MyRegistrationsPage,
});

function MyRegistrationsPage() {
  const { user, loading } = useAuth();
  const query = useQuery({
    queryKey: ["my_registrations", user?.id],
    enabled: !!user?.id,
    queryFn: () => listMyRegistrations(user!.id),
  });

  return (
    <PageShell force="platform" hideChrome>
      <PlatformTopBar />
      <main className="mx-auto w-full max-w-3xl px-3 pb-24 pt-4 sm:px-4">
        <div className="mb-4 flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-sky-500" />
          <h1 className="text-xl font-bold">My registrations</h1>
        </div>

        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        ) : !user ? (
          <div className="rounded-2xl border border-border bg-card px-6 py-12 text-center">
            <p className="font-semibold">Sign in to see your registrations</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Submissions made while signed in are tracked here with their payment status.
            </p>
            <Button asChild className="mt-4">
              <Link to="/auth">Sign in</Link>
            </Button>
          </div>
        ) : query.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        ) : query.isError ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
            <p className="text-sm font-medium text-destructive">Could not load your registrations.</p>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        ) : (query.data ?? []).length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center">
            <p className="font-semibold">No registrations yet</p>
            <p className="mt-1 text-sm text-muted-foreground">When you submit a tournament form while signed in, it will appear here.</p>
            <Button asChild className="mt-4" variant="secondary">
              <Link to="/">Browse open forms</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {(query.data ?? []).map((r) => {
              const paid = r.payment_status === "paid";
              const formHref = r.form_org_slug ? `/${r.form_org_slug}/forms/${r.form_id}` : null;
              return (
                <article key={r.id} className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{r.form_title || "Registration form"}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.form_org_name ? `${r.form_org_name} · ` : ""}
                        Submitted {new Date(r.submitted_at).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={
                        paid
                          ? "shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                          : "shrink-0 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300"
                      }
                    >
                      {paid ? "Paid" : "Pending"}
                    </span>
                  </div>
                  <dl className="mt-3 space-y-1">
                    {Object.entries(r.submission_data ?? {})
                      .slice(0, 4)
                      .map(([key, value]) => (
                        <div key={key} className="flex justify-between gap-3 text-xs">
                          <dt className="shrink-0 text-muted-foreground">Answer</dt>
                          <dd className="max-w-[65%] truncate font-medium">
                            {Array.isArray(value) ? value.join(", ") : typeof value === "string" && value.length > 40 ? `${value.slice(0, 40)}…` : String(value ?? "—")}
                          </dd>
                        </div>
                      ))}
                  </dl>
                  <p className="mt-3 text-[11px] text-muted-foreground">
                    {paid
                      ? "Payment confirmed by the organizer. Good luck!"
                      : "Waiting for the organizer to approve your payment. If you find something is wrong with your submission, please contact the admin."}
                    {r.form_fee ? ` Entry fee: NPR ${r.form_fee}.` : ""}
                  </p>
                  {formHref ? (
                    <a
                      href={formHref}
                      className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open form
                    </a>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </PageShell>
  );
}
