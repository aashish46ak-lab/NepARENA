import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/$orgname/dashboard/$dashboardid/")({
  ssr: false,
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/$orgname/dashboard/$dashboardid/$section",
      params: {
        orgname: params.orgname,
        dashboardid: params.dashboardid,
        section: "overview",
      },
      replace: true,
    });
  },
  component: () => null,
});
