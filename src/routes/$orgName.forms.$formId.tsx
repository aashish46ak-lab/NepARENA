import { createFileRoute } from "@tanstack/react-router";
import { getPublicForm } from "@/lib/forms.functions";
import { PublicFormPage } from "@/components/forms/PublicFormPage";

export const Route = createFileRoute("/$orgName/forms/$formId")({
  loader: ({ params }) =>
    getPublicForm({ data: { slug: params.orgName, id: params.formId } }),
  head: ({ loaderData, params }) => {
    const form = loaderData?.form;
    const title = form ? `${form.title} · NepARENA` : "Registration Form · NepARENA";
    const description =
      form?.description?.trim() ||
      (form?.event_name ? `Register for ${form.event_name} on NepARENA.` : "Register for an organizer event on NepARENA.");
    const site = "NepARENA";
    const url = `https://neparena.xyz/${encodeURIComponent(params.orgName)}/forms/${params.formId}`;

    // Prefer form cover image for rich social previews; fall back to organizer logo.
    const cover = form?.cover_image?.startsWith("https://") ? form.cover_image : null;
    const logo = form?.organizer?.logo_url?.startsWith("https://") ? form.organizer.logo_url : null;
    const image = cover || logo;

    const meta: Array<Record<string, string>> = [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: form?.title || title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: url },
      { property: "og:site_name", content: site },
      { name: "twitter:card", content: image ? "summary_large_image" : "summary" },
      { name: "twitter:title", content: form?.title || title },
      { name: "twitter:description", content: description },
    ];

    if (image) {
      meta.push(
        { property: "og:image", content: image },
        { property: "og:image:alt", content: form?.title || "NepARENA registration form" },
        { name: "twitter:image", content: image },
      );
    }

    return { meta };
  },
  component: () => <PublicFormPage {...Route.useLoaderData()} />,
});
