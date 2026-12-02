import { User } from "lucide-react"
import { RegisterForm } from "@/components/register-form"
import { Card, CardContent } from "@/components/ui/card"

export default function RegisterPage() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center p-4 md:p-6"
      style={{
        backgroundImage: 'url("/img/Login-bg.png")',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat'
      }}>
      <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0 w-full max-w-4xl">
        <CardContent className="grid p-0 md:grid-cols-2">
          <div className="p-4 md:p-6">
            <RegisterForm />
          </div>
          <div className="hidden md:block bg-black/20 backdrop-blur-sm p-6">
            <div className="flex flex-col justify-center h-full space-y-4">
              <div className="flex items-center space-x-2">
                <User className="w-5 h-5 text-white" />
                <h1 className="text-xl font-bold text-white leading-tight">Start Your 10-Day Free Trial</h1>
              </div>
              <p className="text-gray-200 text-sm">
                Unlock comprehensive energy project siting tools — no credit card required.
              </p>
              <div className="space-y-4">
                <div>
                  <h3 className="font-semibold flex items-center space-x-2 text-white text-base mb-1">
                    <span className="inline-block w-4 h-4 mr-3">🌍</span>
                    <span>Environmental Analysis</span>
                  </h3>
                  <p className="text-gray-300 text-sm leading-relaxed">
                    Automated environmental risk assessment including wetlands, flood zones, endangered species, and protected areas mapping.
                  </p>
                </div>
                <div>
                  <h3 className="font-semibold flex items-center space-x-2 text-white text-base mb-1">
                    <span className="inline-block w-4 h-4 mr-3">⚡</span>
                    <span>Infrastructure Intelligence</span>
                  </h3>
                  <p className="text-gray-300 text-sm leading-relaxed">
                    Comprehensive electrical infrastructure analysis with transmission lines, substations, and interconnection feasibility.
                  </p>
                </div>
                <div>
                  <h3 className="font-semibold flex items-center space-x-2 text-white text-base mb-1">
                    <span className="inline-block w-4 h-4 mr-3">🤖</span>
                    <span>AI-Powered Reports</span>
                  </h3>
                  <p className="text-gray-300 text-sm leading-relaxed">
                    Generate comprehensive due diligence reports in minutes with solar resource assessment and energy yield analysis.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      <div className="text-gray-300 text-center text-xs text-balance mt-4">
        By clicking continue, you agree to our{" "}
        <a href="/terms-and-conditions" className="text-gray-200 underline underline-offset-4 hover:text-white">
          Terms of Service
        </a>{" "}
        and{" "}
        <a href="/privacy-policy" className="text-gray-200 underline underline-offset-4 hover:text-white">
          Privacy Policy
        </a>
        .
      </div>
    </div>
  )
}
