import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { HigherLowerGame } from "@/components/HigherLowerGame";
import { buildSeoHead } from "@/lib/seo";
import { ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/games/higher-lower")({
  head: () => ({
    ...buildSeoHead({
      title: "Higher or Lower — NepARENA",
      description: "Higher or Lower on NepARENA.",
      path: "/games/higher-lower",
    }),
  }),
  component: HigherLowerPage,
});

function HigherLowerPage() {
  const router = useRouter();
  return (
    <PageShell force="platform" hideChrome>
      <div className="mx-auto max-w-lg px-4 pb-10 pt-3">
        <button
          type="button"
          onClick={() => router.history.back()}
          className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <HigherLowerGame />
      </div>
    </PageShell>
  );
}
