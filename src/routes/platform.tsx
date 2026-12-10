/**
 * NepARENA Super Admin route — platform administrators only
 */
import { createFileRoute } from "@tanstack/react-router";
import { PLATFORM_NAME } from "@/lib/organizers";
import { SuperAdminPanel } from "@/components/platform/SuperAdminPanel";
import { RequireAccess } from "@/components/RequireAccess";

export const Route = createFileRoute("/platform")({
  ssr: false,
  head: () => ({
    meta: [
      { title: `${PLATFORM_NAME} — Super Admin` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: function PlatformRoute() {
    return (
      <RequireAccess mode="superadmin">
        <SuperAdminPanel />
      </RequireAccess>
    );
  },
});
