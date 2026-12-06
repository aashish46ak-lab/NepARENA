import { createFileRoute } from "@tanstack/react-router";
import { getPublicForm } from "@/lib/forms.functions";
import { PublicFormPage } from "@/components/forms/PublicFormPage";
export const Route = createFileRoute("/$orgName/forms/$formId")({
 loader: ({ params }) => getPublicForm({ data: { slug: params.orgName, id: params.formId } }),
 head: ({ loaderData, params }) => {
  const form = loaderData?.form; const title = form ? `${form.title} · NepARENA` : "Registration Form · NepARENA"; const description = form?.description || "Register for an organizer event on NepARENA.";
  const image = form?.organizer?.logo_url;
  return { meta: [{ title }, { name: "description", content: description }, { property: "og:title", content: form?.title || title }, { property: "og:description", content: description }, { property: "og:type", content: "website" }, { property: "og:url", content: `https://neparena.xyz/${encodeURIComponent(params.orgName)}/forms/${params.formId}` }, { name: "twitter:card", content: "summary" }, ...(image?.startsWith("https://") ? [{ property: "og:image", content: image }, { name: "twitter:image", content: image }] : [])] };
 },
 component: () => <PublicFormPage {...Route.useLoaderData()} />,
});
