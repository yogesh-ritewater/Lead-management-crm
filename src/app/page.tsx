import { Suspense } from "react";
import { useServerData } from "@/router";
import { loadHome } from "./page.data";

// Home sends each role to its start screen: telecallers to their queue, managers and admins to Assign today.
export default function Home() {
  return (
    <Suspense fallback={null}>
      <GoToStart />
    </Suspense>
  );
}

function GoToStart(): null {
  useServerData(loadHome);
  return null;
}
