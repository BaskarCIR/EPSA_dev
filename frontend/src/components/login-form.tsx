import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useState } from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PhoneInput } from "@/components/phone-input"
import { useAuth } from "@/contexts/auth-context"
import { useNavigate, useLocation, Link } from "react-router-dom"
import { toast } from "sonner"
import { phoneAuthService } from "@/services/phone-auth"
import { sendPasswordResetEmail } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { GoogleAuthProvider, signInWithPopup, signInWithCustomToken, OAuthProvider } from "firebase/auth"
import { Eye, EyeOff, MailWarning } from "lucide-react"
import { analyticsService } from "@/services/analytics"
import { validatePhoneNumber } from "@/schemas/phone"
import { validateOtp } from "@/schemas/otp"

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL

function getFriendlyFirebaseAuthError(error: any): string {
  const code = error?.code as string | undefined
  if (!code) return "Invalid email or password."

  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password."
    case "auth/invalid-email":
      return "Please enter a valid email address."
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again."
    case "auth/network-request-failed":
      return "Network error. Please check your connection and try again."
    default:
      return "Login failed. Please try again."
  }
}

export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const [showOtpInput, setShowOtpInput] = useState(false)
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [phoneNumber, setPhoneNumber] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [resetEmail, setResetEmail] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [otp, setOtp] = useState("")
  const [unverifiedEmailNotice, setUnverifiedEmailNotice] = useState<string | null>(null)
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [otpError, setOtpError] = useState<string | null>(null)
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setUnverifiedEmailNotice(null)
    try {
      await login(email, password)
      analyticsService.trackLogin('email')
      const from = location.state?.from?.pathname || "/dashboard"
      navigate(from, { replace: true })
      toast.success("Login successful!")
    } catch (error: any) {
      if (error.message === "EMAIL_NOT_VERIFIED") {
        setUnverifiedEmailNotice(email.trim() || null)
        toast.error("Please verify your email before login. We sent a fresh verification email. Check Spam/Junk and mark EPSA email as Not Spam.");
      } else if (error.message !== "Account deactivated") {
        toast.error(getFriendlyFirebaseAuthError(error));
        console.error("Login error:", error);
        analyticsService.trackError('auth_email_login_failed', error.message);
      }

    } finally {
      setIsLoading(false)
    }
  }

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    const phoneCheck = validatePhoneNumber(phoneNumber)
    if (!phoneCheck.ok) {
      setPhoneError(phoneCheck.message)
      return
    }
    setPhoneError(null)
    setIsLoading(true)
    try {
      await phoneAuthService.sendOTP(phoneNumber)
      setShowOtpInput(true)
      toast.success("OTP sent successfully!")
    } catch (error: any) {
      console.error("Error sending OTP:", error)
      toast.error("Failed to send OTP. Please try again.")
      analyticsService.trackError('auth_otp_send_failed', error.message || 'OTP send failed')
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    const phoneCheck = validatePhoneNumber(phoneNumber)
    if (!phoneCheck.ok) {
      setPhoneError(phoneCheck.message)
      return
    }
    const otpCheck = validateOtp(otp)
    if (!otpCheck.ok) {
      setOtpError(otpCheck.message)
      return
    }
    setPhoneError(null)
    setOtpError(null)
    setIsLoading(true)
    try {
      const response = await phoneAuthService.verifyOTP(phoneNumber, otpCheck.value)
      console.log('Verification response:', response); // Debug log
      
      if (response.success) {
        if (response.firebaseToken) {
          try {
            // Sign in with Firebase using the custom token
            await phoneAuthService.signInWithCustomToken(response.firebaseToken)
            analyticsService.trackLogin('phone')
            const from = location.state?.from?.pathname || "/dashboard"
            navigate(from, { replace: true })
            toast.success("Login successful!")
          } catch (firebaseError: any) {
            console.error('Firebase sign in error:', firebaseError);
            toast.error("Failed to complete login. Please try again.")
            analyticsService.trackError('auth_firebase_signin_failed', firebaseError.message || 'Firebase sign in failed')
          }
        } else {
          console.error('No Firebase token in response:', response);
          toast.error("Authentication failed. Please try again.")
        }
      } else {
        toast.error("Failed to verify OTP")
      }
    } catch (error: any) {
      console.error("Error verifying OTP:", error)
      toast.error("Invalid OTP. Please try again.")
    } finally {
      setIsLoading(false)
    }
  }

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!resetEmail.trim()) {
      toast.error("Please enter your email address")
      return
    }
    
    setIsLoading(true)
    console.log("🔍 Attempting password reset for email:", resetEmail)
    console.log("🔍 Firebase Auth instance:", auth)
    console.log("🔍 Firebase Config:", {
      apiKey: auth.app.options.apiKey,
      authDomain: auth.app.options.authDomain,
      projectId: auth.app.options.projectId
    })
    
    try {
      // Configure action code settings to redirect to your app's password reset page
      const actionCodeSettings = {
        url: `https://epsa.app/auth/reset-password`,
        handleCodeInApp: true,
      }
      
      console.log("🔍 Sending password reset email with settings:", actionCodeSettings)
      await sendPasswordResetEmail(auth, resetEmail, actionCodeSettings)
      console.log("✅ Password reset email sent successfully")
      toast.success("If your email is registered, you will receive a password reset link.")
      setShowForgotPassword(false)
      setResetEmail("")
    } catch (error: any) {
      console.error("❌ Password reset error:", error)
      console.error("❌ Error code:", error.code)
      console.error("❌ Error message:", error.message)
      
      analyticsService.trackError('auth_password_reset_failed', `${error.code}: ${error.message}`);
      
      if (error.code === 'auth/user-not-found') {
        toast.error("No account found with that email. Please sign up first.")
      } else if (error.code === 'auth/invalid-email') {
        toast.error("Please enter a valid email address.")
      } else if (error.code === 'auth/too-many-requests') {
        toast.error("Too many requests. Please wait a moment and try again.")
      } else if (error.code === 'auth/network-request-failed') {
        toast.error("Network error. Please check your connection and try again.")
      } else {
        toast.error("Failed to send reset email. Please try again.")
      }
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      {unverifiedEmailNotice && (
        <div className="w-full flex justify-center">
          <div className="w-full max-w-3xl rounded-xl border border-white/25 bg-white/12 p-4 text-white shadow-xl backdrop-blur-md">
            <div className="flex items-start gap-2">
              <MailWarning className="h-4 w-4 mt-0.5 text-cyan-200" />
              <div className="text-sm leading-6">
                <p className="font-semibold text-white">Email verification required</p>
                <p className="text-gray-100">
                  We sent a verification email to <span className="font-medium">{unverifiedEmailNotice}</span>.
                  Please open the link to activate your account.
                </p>
                <p className="text-gray-200">
                  If you cannot find it, check Spam/Junk and mark EPSA email as Not Spam.
                  Then try login again.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
      <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0">
        <CardContent className="grid p-0 md:grid-cols-2">
          <Tabs defaultValue="email" className="p-6 md:p-8">
            <TabsList className="grid w-full grid-cols-2 mb-6 bg-black/20 border-0">
              <TabsTrigger 
                value="email" 
                className="text-white data-[state=active]:bg-white/20 data-[state=active]:text-white"
              >
                Email
              </TabsTrigger>
              <TabsTrigger 
                value="phone" 
                className="text-white data-[state=active]:bg-white/20 data-[state=active]:text-white"
              >
                Phone
              </TabsTrigger>
            </TabsList>

            <TabsContent value="email">
              {showForgotPassword ? (
                <form onSubmit={handleForgotPassword} className="flex flex-col gap-6">
                  <div className="flex flex-col items-center text-center">
                    <h1 className="text-2xl font-bold text-white">Reset your password</h1>
                    <p className="text-gray-200 text-balance">
                      Enter your email to receive a password reset link
                    </p>
                  </div>
                  <div className="grid gap-3">
                    <Label htmlFor="resetEmail" className="text-white">Email ID</Label>
                    <Input
                      id="resetEmail"
                      type="email"
                      placeholder="m@example.com"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      required
                      className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40"
                    />
                  </div>
                  <Button 
                    type="submit" 
                    className="w-full text-white border-0" 
                    disabled={isLoading}
                  >
                    {isLoading ? "Sending..." : "Send password reset link"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotPassword(false)
                      setResetEmail("")
                    }}
                    className="text-sm text-gray-200 underline-offset-2 hover:underline hover:text-white"
                  >
                    Back to login
                  </button>
                </form>
              ) : (
                <form onSubmit={handleEmailLogin} className="flex flex-col gap-6">
                  <div className="flex flex-col items-center text-center">
                    <h1 className="text-2xl font-bold text-white">Welcome back</h1>
                    <p className="text-gray-200 text-balance">
                      Login to your EPSA account
                    </p>
                  </div>
                  <div className="grid gap-3">
                    <Label htmlFor="email" className="text-white">Email ID</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="m@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value)
                        if (unverifiedEmailNotice) setUnverifiedEmailNotice(null)
                      }}
                      required
                      className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40"
                    />
                  </div>
                  <div className="grid gap-3">
                    <div className="flex items-center">
                      <Label htmlFor="password" className="text-white">Password</Label>
                      <button
                        type="button"
                        onClick={() => setShowForgotPassword(true)}
                        className="ml-auto text-sm text-gray-200 underline-offset-2 hover:underline hover:text-white"
                      >
                        Forgot your password?
                      </button>
                    </div>
                    <div className="relative">
                      <Input 
                        id="password" 
                        type={showPassword ? "text" : "password"} 
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        className="bg-white/10 text-white border-white/20 focus:border-white/40 pr-10" 
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center"
                      >
                        {showPassword ? <EyeOff className="h-5 w-5 text-gray-400" /> : <Eye className="h-5 w-5 text-gray-400" />}
                      </button>
                    </div>
                  </div>
                  <Button 
                    type="submit" 
                    className="w-full text-white border-0" 
                    disabled={isLoading}
                  >
                    {isLoading ? "Logging in..." : "Login"}
                  </Button>
                </form>
              )}
            </TabsContent>

            <TabsContent value="phone">
              <form onSubmit={showOtpInput ? handleVerifyOtp : handleSendOtp} className="flex flex-col gap-6">
                <div className="flex flex-col items-center text-center">
                  <h1 className="text-2xl font-bold text-white">Phone Login</h1>
                  <p className="text-gray-200 text-balance">
                    Login with your phone number
                  </p>
                </div>
                
                <div className="grid gap-3">
                  <Label htmlFor="phone" className="text-white">Phone Number</Label>
                  <PhoneInput 
                    id="phone"
                    value={phoneNumber}
                    onChange={(value) => {
                      setPhoneNumber(value)
                      if (phoneError) setPhoneError(null)
                    }}
                    required 
                    defaultCountry="US" 
                    international
                    aria-invalid={!!phoneError}
                    className="bg-white/10 text-white border-white/20"
                  />
                  {phoneError ? (
                    <p className="text-sm text-red-300" role="alert">{phoneError}</p>
                  ) : null}
                </div>

                {showOtpInput ? (
                  <div className="grid gap-3">
                    <Label htmlFor="otp" className="text-white">Enter OTP</Label>
                    <Input
                      id="otp"
                      type="text"
                      maxLength={6}
                      placeholder="Enter 6-digit OTP"
                      value={otp}
                      onChange={(e) => {
                        setOtp(e.target.value)
                        if (otpError) setOtpError(null)
                      }}
                      required
                      aria-invalid={!!otpError}
                      className="bg-white/10 text-white placeholder:text-gray-400 border-white/20 focus:border-white/40"
                    />
                    {otpError ? (
                      <p className="text-sm text-red-300" role="alert">{otpError}</p>
                    ) : null}
                    <Button 
                      type="submit" 
                      className="w-full text-white border-0" 
                      disabled={isLoading}
                    >
                      {isLoading ? "Verifying..." : "Verify & Login"}
                    </Button>
                  </div>
                ) : (
                  <Button 
                    type="submit" 
                    className="w-full  text-white border-0" 
                    disabled={isLoading}
                  >
                    {isLoading ? "Sending OTP..." : "Send OTP"}
                  </Button>
                )}
              </form>
            </TabsContent>

            <div className="after:border-white/20 relative text-center text-sm after:absolute after:inset-0 after:top-1/2 after:z-0 after:flex after:items-center after:border-t mt-6">
              <span className="text-gray-200 relative z-10 px-2 ">
                Or continue with
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Button
                variant="outline"
                type="button"
                disabled={isLoading}
                className="w-full bg-white/10 text-white hover:bg-white/20 border-white/20"
                onClick={async () => {
                  if (isLoading) return;
                  setIsLoading(true)
                  try {
                    // 1) Sign in with Google
                    const provider = new GoogleAuthProvider();
                    const result   = await signInWithPopup(auth, provider);
                    const idToken  = await result.user.getIdToken();
                  
                    // 2) Send idToken to your unified endpoint
                    const resp = await fetch(`${API_BASE_URL}/auth/google`, {
                      method:      "POST",
                      headers:     { "Content-Type": "application/json" },
                      credentials: "include",
                      body:        JSON.stringify({ idToken })
                    });
                    if (!resp.ok) {
                      const payload = await resp.json().catch(() => ({}));
                      const detail = payload?.detail;
                      const message =
                        typeof detail === "string"
                          ? detail
                          : detail?.message || "Google authentication failed.";
                      throw new Error(message);
                    }

                    // 3) Exchange for your Firebase custom token…
                    const { firebaseToken } = await resp.json();
                    await signInWithCustomToken(auth, firebaseToken);
                    analyticsService.trackLogin('google');
                                  } catch (err: any) {
                  console.error("Google flow error", err);
                  toast.error(err?.message || "Authentication failed. Please try again.");
                } finally {
                  setIsLoading(false)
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
                onClick={async () => {
                if (isLoading) return;
                setIsLoading(true)
                try {
                  // 1) Configure Microsoft provider
                  const msProvider = new OAuthProvider("microsoft.com");
                  msProvider.setCustomParameters({
                    prompt: "select_account",
                    tenant: "common"     // or your specific tenant
                  });
                  // 2) Sign in popup
                  const result     = await signInWithPopup(auth, msProvider);
                  // 3) **Get the Firebase ID token** (not the Azure token)
                  const idToken    = await result.user.getIdToken();
                  // 4) Exchange with your backend
                  const resp = await fetch(`${API_BASE_URL}/auth/microsoft`, {
                    method:      "POST",
                    headers:     { "Content-Type": "application/json" },
                    credentials: "include",
                    body:        JSON.stringify({ idToken })
                  });
                  if (!resp.ok) {
                    const payload = await resp.json().catch(() => ({}));
                    const detail = payload?.detail;
                    const message =
                      typeof detail === "string"
                        ? detail
                        : detail?.message || "Microsoft authentication failed.";
                    throw new Error(message);
                  }
                  const { firebaseToken } = await resp.json();
                  // 5) Sign in to Firebase
                  await signInWithCustomToken(auth, firebaseToken);
                  analyticsService.trackLogin('microsoft');
                } catch (err: any) {
                  console.error("Microsoft flow error", err);
                  toast.error(err?.message || "Authentication failed. Please try again.");
                } finally {
                  setIsLoading(false)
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
            <div className="text-center text-sm text-gray-200">
              Don&apos;t have an account?{" "}
              <Link to="/auth/register" className="text-white underline underline-offset-4 hover:text-blue-300">
                Sign up
              </Link>
            </div>
          </Tabs>
          <div className="relative hidden md:block">
            <img
              src="../img/loginImg-with-Logo.png"
              alt="Image"
              className="absolute inset-0 h-full w-full object-cover"
            />
          </div>
        </CardContent>
      </Card>
      <div className="text-gray-300 text-center text-xs text-balance">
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
