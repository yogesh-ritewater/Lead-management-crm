import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/dal";

// Home sends each role to its start screen: telecallers to their queue, managers and admins to Assign today.
export default function Home() {
  return (
    <Suspense fallback={null}>
      <GoToStart />
    </Suspense>
  );
}

async function GoToStart(): Promise<null> {
  const me = await requireUser();
  redirect(me.role === "telecaller" ? "/queue" : "/assign");
}
