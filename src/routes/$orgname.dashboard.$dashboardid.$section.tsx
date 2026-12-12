import { createFileRoute, redirect } from "@tanstack/react-router";
import { DashboardShell, DASHBOARD_PATH_SECTIONS } from "@/routes/dashboard";

export const Route = createFileRoute("/$orgname/dashboard/$dashboardid/$section")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Organizer Dashboard — NepARENA" },
      { name: "robots", content: "noindex" },
    ],
  }),
  beforeLoad: ({ params }) => {
    if (
      !(DASHBOARD_PATH_SECTIONS as readonly string[]).includes(params.section)
    ) {
      throw redirect({
        to: "/$orgname/dashboard/$dashboardid/$section",
        params: {
          orgname: params.orgname,
          dashboardid: params.dashboardid,
          section: "overview",
        },
        replace: true,
      });
    }
  },
  component: OrgDashboardSectionPage,
});

function OrgDashboardSectionPage() {
  const { orgname, dashboardid, section } = Route.useParams();
  return (
    <DashboardShell
      forcedSlug={orgname}
      forcedDashboardId={dashboardid}
      section={section}
    />
  );
}
