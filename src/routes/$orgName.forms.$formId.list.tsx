import { createFileRoute } from "@tanstack/react-router";
import { getPublicForm } from "@/lib/forms.functions";
import { PublicParticipantsList } from "@/components/forms/PublicParticipantsList";
import { PageShell } from "@/components/PageShell";

export const Route = createFileRoute("/$orgName/forms/$formId/list")({
  loader: ({ params }) =>
    getPublicForm({ data: { slug: params.orgName, id: params.formId } }),
  head: ({ loaderData, params }) => {
    const form = loaderData?.form;
    const title = form
      ? `Participants · ${form.event_name || form.title} · NepARENA`
      : "Participants · NepARENA";
    return {
      meta: [
        { title },
        { name: "description", content: "Public registration participants list" },
        { name: "robots", content: "noindex" },
        { property: "og:title", content: title },
        {
          property: "og:url",
          content: `https://neparena.xyz/${encodeURIComponent(params.orgName)}/forms/${params.formId}/list`,
        },
      ],
    };
  },
  component: function PublicListRoute() {
    const { form, unavailable } = Route.useLoaderData();
    const { orgName, formId } = Route.useParams();
    if (unavailable || !form) {
      return (
        <PageShell force="platform" hideChrome>
          <div className="mx-auto max-w-md px-4 py-20 text-center text-muted-foreground">
            Form not found or unavailable.
          </div>
        </PageShell>
      );
    }
    return (
      <PageShell force="platform" hideChrome>
        <PublicParticipantsList
          formId={formId}
          orgName={orgName}
          organizer={form.organizer}
        />
      </PageShell>
    );
  },
});
