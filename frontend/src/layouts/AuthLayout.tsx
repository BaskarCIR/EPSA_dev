import { SuspenseOutlet } from "@/components/SuspenseOutlet"
import { PublicRoute } from "@/components/public-route"
import usePageView from '@/hooks/usePageView'

export default function AuthLayout() {
  usePageView();
  
  return (
    <PublicRoute>
      <SuspenseOutlet />
    </PublicRoute>
  )
}
