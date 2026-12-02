import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import { LoadingScreen } from "@/components/loading-screen";

/**
 * `Outlet` with the Suspense boundary that lazily-loaded route chunks need.
 * Sits inside the layout so chrome (sidebar, nav) stays mounted while the next
 * page chunk is in flight.
 */
export function SuspenseOutlet() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <Outlet />
    </Suspense>
  );
}
