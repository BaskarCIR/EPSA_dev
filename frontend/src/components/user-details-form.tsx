import { cn } from "@/lib/utils"
import { useUser } from "@/contexts/UserContext"
import { toast } from "sonner"
import { auth } from "@/lib/firebase"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PhoneInput } from "@/components/phone-input"
import { useState } from "react"
import { validatePhoneNumber } from "@/schemas/phone"
import { validateNonEmptyTrimmed } from "@/schemas/common"
import { validateOrganizationName } from "@/schemas/userProfile"
import { emailSchema } from "@/schemas/email"
import { clearFieldError, type FieldErrors } from "@/lib/validation"
import { useNavigate } from "react-router-dom"

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL

interface UserDetailsFormProps extends React.ComponentProps<"form"> {
  /** If coming from Google sign-in, can prefill name/email */
  initialGoogleProfile?: {
    idToken:      string
    email:        string
    fullName?:    string
    photoURL?:    string
  }
  onSuccess?: () => void
}

interface UserDetailsFormData {
  firstName:        string
  lastName:         string
  phoneNumber:      string
  email:            string
  organizationName: string
}

export function UserDetailsForm({
  className,
  initialGoogleProfile,
  onSuccess,
  ...props
}: UserDetailsFormProps) {
    const { user: dbUser } = useUser()
  const navigate = useNavigate()
  // The login email can't be changed here (the backend rejects it); only an
  // account without one may set it.
  const accountEmail = auth.currentUser?.email || ""
  const [formData, setFormData] = useState<UserDetailsFormData>({
    firstName:
    initialGoogleProfile?.fullName?.split(" ")[0]
      || dbUser?.firstName
      || auth.currentUser?.displayName?.split(" ")[0]
      || "",
    lastName:
    initialGoogleProfile?.fullName?.split(" ").slice(1).join(" ")
      || dbUser?.lastName
      || auth.currentUser?.displayName?.split(" ").slice(1).join(" ")
      || "",
    phoneNumber:
    dbUser?.phoneNumber
      || auth.currentUser?.phoneNumber    // ← Auth‐record fallback
      || "",
    email:
    accountEmail
      || initialGoogleProfile?.email
      || dbUser?.email
      || auth.currentUser?.email
      || "",
    organizationName:
    dbUser?.organizationName             // only in Firestore today
      || ""
  })
  const [isLoading, setIsLoading] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<keyof UserDetailsFormData>>({})

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    const field = name as keyof UserDetailsFormData
    setFormData(prev => ({ ...prev, [name]: value }))
    setFieldErrors((prev) => clearFieldError(prev, field))
  }

  const handlePhoneChange = (value: string) => {
    setFormData(prev => ({ ...prev, phoneNumber: value }))
    setFieldErrors((prev) => clearFieldError(prev, 'phoneNumber'))
  }

  const validateForm = (): boolean => {
    const errors: FieldErrors<keyof UserDetailsFormData> = {}

    const first = validateNonEmptyTrimmed(formData.firstName, 'First name')
    if (!first.ok) errors.firstName = first.message

    const last = validateNonEmptyTrimmed(formData.lastName, 'Last name')
    if (!last.ok) errors.lastName = last.message

    const phone = validatePhoneNumber(formData.phoneNumber)
    if (!phone.ok) errors.phoneNumber = phone.message

    const emailResult = emailSchema.safeParse(formData.email)
    if (!emailResult.success) {
      errors.email = emailResult.error.issues[0]?.message ?? 'Invalid email.'
    }

    const org = validateOrganizationName(formData.organizationName)
    if (!org.ok) errors.organizationName = org.message

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateForm()) return

    setIsLoading(true)
    const { firstName, lastName, phoneNumber, email, organizationName } = formData
    try {
      // 1) grab a fresh ID token
      const idToken = await auth.currentUser!.getIdToken(/* forceRefresh */ false)
      // 2) send to your new details endpoint
      const resp = await fetch(`${API_BASE_URL}/auth/details`, {
        method:      "POST",
        headers:     { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          idToken,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phoneNumber,
          email: email.trim(),
          organizationName: organizationName.trim(),
        })
      })
      if (!resp.ok) {
        const err = await resp.json()
        const detail = err?.detail
        const message = typeof detail === 'string'
          ? detail
          : (detail?.message || "Failed to save details")
        const code = typeof detail === 'object' ? detail?.code : undefined
        // If org approval is required, route them to the pending approval page immediately.
        if (resp.status === 409 || code === "ORG_APPROVAL_REQUIRED") {
          navigate("/no-access/pending-org-approval", {
            replace: true,
            state: { reason: "pending-org-approval", message },
          })
          return
        }
        throw new Error(message)
      }
      toast.success("Details saved!")
      // 3) redirect or let parent know we’re done:
      onSuccess?.()
    } catch (err: any) {
      console.error("Details submit error", err)
      toast.error("Failed to save details.", {
        description: err.message || "Please try again."
      })
      
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className={cn("flex flex-col gap-6", className)}>
    <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0">
      <CardContent className="grid p-0 md:grid-cols-2">
        <form
          {...props}
          className="p-6 md:p-8 flex flex-col gap-4"
          onSubmit={handleSubmit}
        >
      <div className="flex flex-col items-center gap-1 text-center">
        <h1 className="text-xl font-bold text-white">Almost There!</h1>
        <p className="text-gray-200 text-sm text-balance">
          Just a few more details
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="firstName" className="text-white text-sm">
            First Name
          </Label>
          <Input
            id="firstName"
            name="firstName"
            placeholder="John"
            required
            value={formData.firstName}
            onChange={handleInputChange}
            aria-invalid={!!fieldErrors.firstName}
            className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40 h-9 text-sm"
          />
          {fieldErrors.firstName ? (
            <p className="text-xs text-red-300" role="alert">{fieldErrors.firstName}</p>
          ) : null}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="lastName" className="text-white text-sm">
            Last Name
          </Label>
          <Input
            id="lastName"
            name="lastName"
            placeholder="Doe"
            required
            value={formData.lastName}
            onChange={handleInputChange}
            aria-invalid={!!fieldErrors.lastName}
            className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40 h-9 text-sm"
          />
          {fieldErrors.lastName ? (
            <p className="text-xs text-red-300" role="alert">{fieldErrors.lastName}</p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="phoneNumber" className="text-white text-sm">
            Phone Number
          </Label>
          <div className="[&_.PhoneInputCountry]:bg-white/10 [&_.PhoneInputCountry]:text-white [&_.PhoneInputCountrySelect]:bg-white/10 [&_.PhoneInputCountrySelect]:text-white [&_.PhoneInputCountrySelectArrow]:border-t-white [&_.PhoneInputCountrySelect_option]:text-black [&_.PhoneInputCountry]:h-9 [&_.PhoneInputCountry]:px-2">
            <PhoneInput
              id="phoneNumber"
              value={formData.phoneNumber}
              onChange={handlePhoneChange}
              defaultCountry="US"
              international
              className="bg-white/10 text-white border-white/20 [&_input]:bg-transparent [&_input]:text-white [&_input]:border-0 [&_input]:h-9 [&_input]:text-sm"
            />
          </div>
          {fieldErrors.phoneNumber ? (
            <p className="text-xs text-red-300" role="alert">{fieldErrors.phoneNumber}</p>
          ) : null}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="email" className="text-white text-sm">
            Email ID
          </Label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="m@example.com"
            required
            value={formData.email}
            onChange={handleInputChange}
            readOnly={!!accountEmail}
            aria-describedby={accountEmail ? "email-locked-note" : undefined}
            aria-invalid={!!fieldErrors.email}
            className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40 h-9 text-sm read-only:opacity-70"
          />
          {accountEmail ? (
            <p id="email-locked-note" className="text-xs text-gray-300">
              This is the email you signed in with and can't be changed here.
            </p>
          ) : null}
          {fieldErrors.email ? (
            <p className="text-xs text-red-300" role="alert">{fieldErrors.email}</p>
          ) : null}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="organizationName" className="text-white text-sm">
            Organization Name
          </Label>
          <Input
            id="organizationName"
            name="organizationName"
            placeholder="Organization Name"
            required
            value={formData.organizationName}
            onChange={handleInputChange}
            aria-invalid={!!fieldErrors.organizationName}
            className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40 h-9 text-sm"
          />
          {fieldErrors.organizationName ? (
            <p className="text-xs text-red-300" role="alert">{fieldErrors.organizationName}</p>
          ) : null}
        </div>
        <Button
          type="submit"
          className="w-full text-white border-0 h-9 text-sm font-semibold"
          disabled={isLoading}
        >
          {isLoading ? "Registering..." : "Register"}
        </Button>
      </div>
    </form>
        <div className="relative hidden md:block">
        <img
          src="../../img/loginImg-with-Logo.png"
          alt="Image"
          className="absolute inset-0 h-full w-full object-cover"
        />
        </div>
      </CardContent>
    </Card>
  </div>
  )
}