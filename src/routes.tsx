// Every page of the app, at the same addresses as the Next.js version (src/app/**/page.tsx).
import { createBrowserRouter, Outlet } from "react-router";
import { RouteError } from "@/components/route-error";
import Home from "@/app/page";
import LoginPage from "@/app/login/page";
import AccountOffPage from "@/app/account-off/page";
import AppLayout from "@/app/(app)/layout";
import LeadLayout from "@/app/(app)/leads/(lead)/layout";
import ListsPage from "@/app/(app)/admin/lists/page";
import LogPage from "@/app/(app)/admin/log/page";
import StatesPage from "@/app/(app)/admin/states/page";
import UsersPage from "@/app/(app)/admin/users/page";
import AppointmentsPage from "@/app/(app)/appointments/page";
import AssignPage from "@/app/(app)/assign/page";
import AssignedPage from "@/app/(app)/assign/assigned/page";
import DistrictsPage from "@/app/(app)/assign/districts/page";
import BatchesPage from "@/app/(app)/batches/page";
import BatchPage from "@/app/(app)/batches/[id]/page";
import DashboardPage from "@/app/(app)/dashboard/page";
import NotesPage from "@/app/(app)/dashboard/notes/page";
import ImportPage from "@/app/(app)/import/page";
import LeadPage from "@/app/(app)/leads/(lead)/[id]/page";
import LeadsPage from "@/app/(app)/leads/unassigned/page";
import MasterSheetPage from "@/app/(app)/master-sheet/page";
import QueuePage from "@/app/(app)/queue/page";
import AllMyLeadsPage from "@/app/(app)/queue/all/page";
import ReviewPage from "@/app/(app)/review/page";

const layout = (Layout: React.ComponentType<{ children: React.ReactNode }>) => (
  <Layout>
    <Outlet />
  </Layout>
);

export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/login", element: <LoginPage /> },
      { path: "/account-off", element: <AccountOffPage /> },
      {
        element: layout(AppLayout),
        errorElement: <RouteError />,
        children: [
          { path: "/admin/lists", element: <ListsPage /> },
          { path: "/admin/log", element: <LogPage /> },
          { path: "/admin/states", element: <StatesPage /> },
          { path: "/admin/users", element: <UsersPage /> },
          { path: "/appointments", element: <AppointmentsPage /> },
          { path: "/assign", element: <AssignPage /> },
          { path: "/assign/assigned", element: <AssignedPage /> },
          { path: "/assign/districts", element: <DistrictsPage /> },
          { path: "/batches", element: <BatchesPage /> },
          { path: "/batches/:id", element: <BatchPage /> },
          { path: "/dashboard", element: <DashboardPage /> },
          { path: "/dashboard/notes", element: <NotesPage /> },
          { path: "/import", element: <ImportPage /> },
          { path: "/leads/unassigned", element: <LeadsPage /> },
          { path: "/master-sheet", element: <MasterSheetPage /> },
          { path: "/queue", element: <QueuePage /> },
          { path: "/queue/all", element: <AllMyLeadsPage /> },
          { path: "/review", element: <ReviewPage /> },
          { element: layout(LeadLayout), children: [{ path: "/leads/:id", element: <LeadPage /> }] },
          { path: "*", element: <RouteError notFound /> },
        ],
      },
    ],
  },
]);
