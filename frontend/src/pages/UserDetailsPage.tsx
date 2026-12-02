import { UserDetailsForm } from "@/components/user-details-form"
import { useAuth } from "@/contexts/auth-context"
import { useNavigate, useLocation } from "react-router-dom"
import { useUser } from "@/contexts/UserContext"
import { Button } from "@/components/ui/button"

export default function UserDetailsPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { logout } = useAuth()
  const { reloadUser } = useUser()
  return (
    <div
      className="flex min-h-svh flex-col items-center justify-center p-6 md:p-10"
      style={{
        backgroundImage: 'url("/img/Login-bg.png")',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat'
      }}
    >
      {/* <img src="/Logo-Placeholder.svg" alt="Logo" className="h-15 w-auto m-2" /> */}
      <div className="w-full max-w-sm md:max-w-3xl">
        <UserDetailsForm
         onSuccess={async () => {
            // 1) re-fetch the Firestore user so phoneNumber is set in React
            await reloadUser()
            // 2) now navigate back into the app
            const from = location.state?.from?.pathname || "/dashboard"
            navigate(from, { replace: true })
          }}
        />
      </div>
      <footer className="mt-6 text-center text-gray-400 text-xs w-full">
        © {new Date().getFullYear()} CIR Inc. All rights reserved.
        <br/>
        <a
          href="/privacy-policy"
          className="text-blue-200 hover:underline"
        >
          Privacy Policy
        </a>{" "}
        |{" "}
        <a
          href="/terms-and-conditions"
          className="text-blue-200 hover:underline"
        >
          Terms of Service
        </a>
        <Button
          variant="ghost"
          className="ml-2 text-xs text-red-400 hover:text-red-600"
          onClick={async () => {
            try {
              await logout()
              window.location.href = "/auth/login"
            } catch (e) {
              console.error("Logout error:", e)
            }
          }}
        >
          Logout
        </Button>
      </footer>
    </div>
  )
}