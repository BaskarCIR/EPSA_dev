import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PhoneInput } from "@/components/phone-input"
import { Link, useNavigate } from "react-router-dom"
import { useState } from "react"
import { toast } from "sonner"
import axios from "axios"
import { auth } from "@/lib/firebase"
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCustomToken,
  OAuthProvider,
  signInWithEmailAndPassword,
  sendEmailVerification,
  signOut
} from "firebase/auth"
import { analyticsService } from "@/services/analytics"
import { TermsAndConditionsDialog } from "@/components/TermsAndConditionsDialog"
import { validatePhoneNumber } from "@/schemas/phone"
import { validatePassword } from "@/schemas/password"
import { validateNonEmptyTrimmed } from "@/schemas/common"
import { validateOrganizationName } from "@/schemas/userProfile"
import { emailSchema } from "@/schemas/email"
import { clearFieldError, type FieldErrors } from "@/lib/validation"

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';
const TEMP_UNVERIFIED_SESSION_KEY = "epsa_allow_unverified_session";

type PendingRegistrationAction = 'email' | 'google' | 'microsoft' | null;

type RegisterField = keyof RegisterFormData;

interface RegisterFormData {
  firstName: string;
  lastName: string;
  phoneNumber: string;
  email: string;
  organizationName: string;
  password: string;
}

function getApiErrorMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object") {
    const message = (detail as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

export function RegisterForm({
  className,
  ...props
}: React.ComponentProps<"form">) {
  const [isLoading, setIsLoading] = useState(false);
  const [termsDialogOpen, setTermsDialogOpen] = useState(false);
  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingRegistrationAction>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<RegisterField>>({});
  const [formData, setFormData] = useState<RegisterFormData>({
    firstName: "",
    lastName: "",
    phoneNumber: "",
    email: "",
    organizationName: "",
    password: ""
  });
  const navigate = useNavigate();

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const field = name as RegisterField;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    setFieldErrors((prev) => clearFieldError(prev, field));
  };

  const handlePhoneChange = (value: string) => {
    setFormData(prev => ({
      ...prev,
      phoneNumber: value
    }));
    setFieldErrors((prev) => clearFieldError(prev, 'phoneNumber'));
  };

  const validateRegisterForm = (): boolean => {
    const errors: FieldErrors<RegisterField> = {};

    const first = validateNonEmptyTrimmed(formData.firstName, 'First name');
    if (!first.ok) errors.firstName = first.message;

    const last = validateNonEmptyTrimmed(formData.lastName, 'Last name');
    if (!last.ok) errors.lastName = last.message;

    const phone = validatePhoneNumber(formData.phoneNumber);
    if (!phone.ok) errors.phoneNumber = phone.message;

    const emailResult = emailSchema.safeParse(formData.email);
    if (!emailResult.success) {
      errors.email = emailResult.error.issues[0]?.message ?? 'Invalid email.';
    }

    const org = validateOrganizationName(formData.organizationName);
    if (!org.ok) errors.organizationName = org.message;

    const password = validatePassword(formData.password);
    if (!password.ok) errors.password = password.message;

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const doEmailRegister = async () => {
    if (!validateRegisterForm()) return;
    setIsLoading(true);
    try {
      const response = await axios.post(`${API_BASE_URL}/auth/register`, {
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        phoneNumber: formData.phoneNumber,
        email: formData.email.trim(),
        organizationName: formData.organizationName.trim(),
        password: formData.password,
        termsAccepted: true
      });
      if (response.data) {
        let verificationSent = false;
        try {
          sessionStorage.setItem(TEMP_UNVERIFIED_SESSION_KEY, "1");
          const credential = await signInWithEmailAndPassword(
            auth,
            formData.email.trim(),
            formData.password
          );
          await sendEmailVerification(credential.user, {
            url: `${window.location.origin}/auth/reset-password`
          });
          verificationSent = true;
          await signOut(auth);
        } catch (verificationError) {
          console.warn("Could not send Firebase verification email immediately:", verificationError);
          await signOut(auth).catch(() => undefined);
        } finally {
          sessionStorage.removeItem(TEMP_UNVERIFIED_SESSION_KEY);
        }

        const apiMessage = response.data?.message || "Registration successful. Please verify your email to activate your account.";
        toast.success(apiMessage);
        if (verificationSent) {
          toast.info("Check your inbox. If not found, check Spam/Junk and mark EPSA email as Not Spam.");
        } else {
          toast.info("Please login to resend verification email if needed. Also check Spam/Junk and mark EPSA email as Not Spam.");
        }
        navigate("/auth/login");
      }
    } catch (error: any) {
      console.error("Registration error:", error);
      const apiMessage = getApiErrorMessage(
        error.response?.data?.detail,
        "Failed to register. Please try again."
      );
      if (apiMessage) {
        console.error("Registration validation errors:", apiMessage);
        toast.error(apiMessage);
      } else {
        toast.error("Failed to register. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const doGoogleAuth = async () => {
    setIsLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const idToken = await result.user.getIdToken();
      const resp = await fetch(`${API_BASE_URL}/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ idToken, termsAccepted: true })
      });
      const { firebaseToken } = await resp.json();
      await signInWithCustomToken(auth, firebaseToken);
    } catch (err: any) {
      console.error("Google flow error", err);
      toast.error("Authentication failed. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const doMicrosoftAuth = async () => {
    setIsLoading(true);
    try {
      const msProvider = new OAuthProvider("microsoft.com");
      msProvider.setCustomParameters({
        prompt: "select_account",
        tenant: "common"
      });
      const result = await signInWithPopup(auth, msProvider);
      const idToken = await result.user.getIdToken();
      const resp = await fetch(`${API_BASE_URL}/auth/microsoft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ idToken, termsAccepted: true })
      });
      const { firebaseToken } = await resp.json();
      await signInWithCustomToken(auth, firebaseToken);
      analyticsService.trackLogin('microsoft');
    } catch (err: any) {
      console.error("Microsoft flow error", err);
      toast.error("Authentication failed. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleTermsAgree = () => {
    setHasAcceptedTerms(true);
    if (pendingAction === 'email') {
      doEmailRegister();
    } else if (pendingAction === 'google') {
      doGoogleAuth();
    } else if (pendingAction === 'microsoft') {
      doMicrosoftAuth();
    }
    setPendingAction(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (hasAcceptedTerms) {
      doEmailRegister();
    } else {
      setPendingAction('email');
      setTermsDialogOpen(true);
    }
  };

  return (
    <form className={cn("flex flex-col gap-4", className)} {...props} onSubmit={handleSubmit}>
      <div className="flex flex-col items-center gap-1 text-center">
        <h1 className="text-xl font-bold text-white">Create New Account</h1>
        <p className="text-gray-200 text-sm text-balance">
          Register for your EPSA account
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="firstName" className="text-white text-sm">First Name</Label>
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
          <Label htmlFor="lastName" className="text-white text-sm">Last Name</Label>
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
          <Label htmlFor="phoneNumber" className="text-white text-sm">Phone Number</Label>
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
          <Label htmlFor="email" className="text-white text-sm">Email ID</Label>
          <Input 
            id="email" 
            name="email"
            type="email" 
            placeholder="m@example.com" 
            required 
            value={formData.email}
            onChange={handleInputChange}
            aria-invalid={!!fieldErrors.email}
            className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40 h-9 text-sm"
          />
          {fieldErrors.email ? (
            <p className="text-xs text-red-300" role="alert">{fieldErrors.email}</p>
          ) : null}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="organizationName" className="text-white text-sm">Organization Name</Label>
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
        <div className="grid gap-1.5">
          <Label htmlFor="password" className="text-white text-sm">Password</Label>
          <Input 
            id="password" 
            name="password"
            type="password" 
            required 
            value={formData.password}
            onChange={handleInputChange}
            aria-invalid={!!fieldErrors.password}
            className="bg-white/10 text-white border-white/20 focus:border-white/40 h-9 text-sm"
          />
          {fieldErrors.password ? (
            <p className="text-xs text-red-300" role="alert">{fieldErrors.password}</p>
          ) : (
            <p className="text-xs text-gray-300">At least 6 characters.</p>
          )}
        </div>
        <Button 
          type="submit" 
          className="w-full text-white border-0 h-9 text-sm font-semibold" 
          disabled={isLoading}
        >
          {isLoading ? "Registering..." : "Register"}
        </Button>
        <div className="after:border-white/20 relative text-center text-sm
                        after:absolute after:inset-0 after:top-1/2
                        after:z-0 after:flex after:items-center after:border-t mt-6">
          <span className="text-gray-200 relative z-10 px-2">
            Or continue with
          </span>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Button
            variant="outline"
            type="button"
            disabled={isLoading}
            className="w-full bg-white/10 text-white hover:bg-white/20 border-white/20"
            onClick={() => {
              if (hasAcceptedTerms) {
                doGoogleAuth();
              } else {
                setPendingAction('google');
                setTermsDialogOpen(true);
              }
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-5 h-5">
                      <path
                        d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
                        fill="currentColor"
                      />
                    </svg>
            <span className="sr-only">Login with Google</span>
          </Button>
          <Button 
            variant="outline" 
            type="button" 
            disabled={isLoading}
            className="w-full bg-white/10 text-white hover:bg-white/20 border-white/20"
            onClick={() => {
              if (hasAcceptedTerms) {
                doMicrosoftAuth();
              } else {
                setPendingAction('microsoft');
                setTermsDialogOpen(true);
              }
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-5 h-5">
                  <path
                    d="M1 1h10v10H1V1zm12 0h10v10H13V1zM1 13h10v10H1V13zm12 0h10v10H13V13z"
                    fill="currentColor"
                  />
                </svg>
            <span className="sr-only">Login with Microsoft</span>
          </Button>
        </div>
      </div>
      <div className="text-center text-sm text-gray-200">
        Already have an account?{" "}
        <Link to="/auth/login" className="text-white underline underline-offset-4 hover:text-blue-300">
          Login
        </Link>
      </div>
      <TermsAndConditionsDialog
        open={termsDialogOpen}
        onOpenChange={(open) => {
          setTermsDialogOpen(open);
          if (!open) setPendingAction(null);
        }}
        onAgree={handleTermsAgree}
      />
    </form>
  )
}
