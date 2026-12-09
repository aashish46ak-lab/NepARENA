/** Organizer public hub — temporary compact shell with Forms (full hub UI can be restored next) */
import { Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { getOrganizerBySlug } from "@/lib/organizers";
import { Button } from "@/components/ui/button";
import { Loader2, FileText } from "lucide-react";
import { ActiveForms } from "@/components/forms/ActiveForms";

export function OrganizerPublicPage() {
  const { slug } = useParams({ from: "/o/$slug" });
  const { data: organizer, isLoading, isError } = useQuery({
    queryKey: ["organizer", slug],
    queryFn: () => getOrganizerBySlug(slug),
    enabled: !!slug,
  });

  if (isLoading) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="grid min-h-[50vh] place-items-center">
          <Loader2 className="h-8 w-8 animate-spin text-sky-500" />
        </div>
      </PageShell>
    );
  }

  if (isError || !organizer) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <p className="text-neutral-400">Organizer not found.</p>
          <Button asChild className="mt-4">
            <Link to="/organizers">Browse organizers</Link>
          </Button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell force="platform" hideChrome>
      <div className="min-h-[100dvh] bg-[#0a0a0a] px-4 pb-24 pt-4 text-white">
        <div className="mx-auto max-w-lg space-y-4 sm:max-w-2xl">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold">{organizer.name}</h1>
              <p className="text-xs text-neutral-500">@{organizer.slug}</p>
            </div>
            <Link
              to="/o/$slug/forms"
              params={{ slug: organizer.slug }}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200"
            >
              <FileText className="h-3.5 w-3.5" /> Forms
            </Link>
          </div>
          <p className="text-sm text-neutral-300">{organizer.description || "No bio yet"}</p>
          <ActiveForms organizerId={organizer.id} orgSlug={organizer.slug} title="Registration forms" />
          <p className="pt-8 text-center text-[11px] text-neutral-600">
            Powered by{" "}
            <Link to="/" className="text-neutral-400">
              NepARENA
            </Link>
          </p>
        </div>
      </div>
    </PageShell>
  );
}
