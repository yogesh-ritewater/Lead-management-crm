// Every page of the app (src/pages) and its address.
import { createBrowserRouter, Outlet } from "react-router";
import { RouteError } from "@/components/route-error";
import Home from "@/pages/home";
import LoginPage from "@/pages/login";
import AccountOffPage from "@/pages/account-off";
import AppLayout from "@/layouts/app-layout";
import LeadLayout from "@/layouts/lead-layout";
import ListsPage from "@/pages/admin/lists";
import LogPage from "@/pages/admin/log";
import StatesPage from "@/pages/admin/states";
import UsersPage from "@/pages/admin/users";
import AppointmentsPage from "@/pages/appointments";
import BookedPage from "@/pages/appointments/booked";
import AddLeadPage from "@/pages/leads/add";
import RecentLeadsPage from "@/pages/leads/recent";
import AssignPage from "@/pages/assign";
import AssignedPage from "@/pages/assign/assigned";
import DistrictsPage from "@/pages/assign/districts";
import BatchesPage from "@/pages/batches";
import BatchPage from "@/pages/batches/detail";
import DashboardPage from "@/pages/dashboard";
import NotesPage from "@/pages/dashboard/notes";
import ImportPage from "@/pages/import";
import LeadPage from "@/pages/lead";
import LeadsPage from "@/pages/leads";
import MasterSheetPage from "@/pages/master-sheet";
import QueuePage from "@/pages/queue";
import AllMyLeadsPage from "@/pages/queue/all";
import RecallPage from "@/pages/recall";
import ReviewPage from "@/pages/review";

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
          { path: "/appointments/booked", element: <BookedPage /> },
          { path: "/dashboard", element: <DashboardPage /> },
          { path: "/dashboard/notes", element: <NotesPage /> },
          { path: "/import", element: <ImportPage /> },
          { path: "/leads/add", element: <AddLeadPage /> },
          { path: "/leads", element: <RecentLeadsPage /> },
          { path: "/leads/unassigned", element: <LeadsPage /> },
          { path: "/master-sheet", element: <MasterSheetPage /> },
          { path: "/queue", element: <QueuePage /> },
          { path: "/queue/all", element: <AllMyLeadsPage /> },
          { path: "/recall", element: <RecallPage /> },
          { path: "/review", element: <ReviewPage /> },
          { element: layout(LeadLayout), children: [{ path: "/leads/:id", element: <LeadPage /> }] },
          { path: "*", element: <RouteError notFound /> },
        ],
      },
    ],
  },
]);
