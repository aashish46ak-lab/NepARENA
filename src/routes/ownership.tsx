import { createFileRoute, Link } from "@tanstack/react-router";
import { buildSeoHead } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { PLATFORM_NAME } from "@/lib/organizers";
import { Mail, ArrowLeft, MapPin } from "lucide-react";

export const Route = createFileRoute("/ownership")({
  head: () => ({
    ...buildSeoHead({
      title: "Platform Info",
      description:
        "Platform information for NepARENA — the multi-organizer esports tournament platform for eFootball, Free Fire, PUBG, Valorant, Chess and more. Developed by Ashish Khadka (aashish46ak@gmail.com), Itahari, Nepal.",
      path: "/ownership",
    }),
  }),
  component: OwnershipPage,
});

function OwnershipPage() {
  return (
    <PageShell force="platform">
      <div className="mx-auto max-w-3xl px-4 py-12">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>
        <h1 className="text-3xl font-bold tracking-tight">Platform info</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          About the {PLATFORM_NAME} platform and who built it
        </p>
        <div className="mx-auto mt-10 max-w-md">
          <div className="rounded-3xl border border-border bg-card p-6 text-center shadow-xl">
            <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br from-sky-500 to-violet-600 text-2xl font-bold text-white shadow-lg">
              AK
            </div>
            <p className="mt-4 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              Developed by
            </p>
            <h2 className="mt-1 text-xl font-semibold">Ashish Khadka</h2>
            <a
              href="mailto:aashish46ak@gmail.com"
              className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <Mail className="h-3.5 w-3.5" />
              aashish46ak@gmail.com
            </a>
            <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" />
              Itahari, Koshi Province, Nepal
            </p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              System architecture, product vision, development and roadmap for NepARENA — the
              multi-organizer platform hosting tournaments across eFootball, Free Fire, PUBG,
              MLBB, EA FC, Valorant and Chess.
            </p>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
