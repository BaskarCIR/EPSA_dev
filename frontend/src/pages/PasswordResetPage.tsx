import { useState, useEffect } from "react"
import { useSearchParams, Link } from "react-router-dom"
import { applyActionCode, checkActionCode, confirmPasswordReset, verifyPasswordResetCode } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { CheckCircle, Eye, EyeOff, AlertCircle } from "lucide-react"
import { toast } from "sonner"

export default function PasswordResetPage() {
  const [searchParams] = useSearchParams()
  
  // Get parameters from URL
  const mode = searchParams.get('mode')
  const actionCode = searchParams.get('oobCode')
  
  // Component state
  const [isLoading, setIsLoading] = useState(false)
  const [isVerifying, setIsVerifying] = useState(true)
  const [userEmail, setUserEmail] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [error, setError] = useState("")
  const isVerifyEmailMode = mode === 'verifyEmail'

  // Verify the action code when component mounts
  useEffect(() => {
    const verifyCode = async () => {
      try {
        if (!actionCode) {
          setError("Invalid action link. Please request a new one.")
          setIsVerifying(false)
          return
        }

        if (mode === 'verifyEmail') {
          const info = await checkActionCode(auth, actionCode)
          const emailFromCode = (info.data as any)?.email || ""
          if (emailFromCode) {
            setUserEmail(emailFromCode)
          }
          await applyActionCode(auth, actionCode)
          setIsSuccess(true)
          toast.success("Email verified successfully!")
          setIsVerifying(false)
          return
        }

        if (mode !== 'resetPassword') {
          setError("Invalid password reset link. Please request a new one.")
          setIsVerifying(false)
          return
        }

        console.log("🔍 Verifying password reset code:", actionCode)
        const email = await verifyPasswordResetCode(auth, actionCode)
        console.log("✅ Code verified for email:", email)
        setUserEmail(email)
        setIsVerifying(false)
      } catch (error: any) {
        console.error("❌ Error verifying code:", error)
        if (error.code === 'auth/expired-action-code') {
          setError(
            mode === 'verifyEmail'
              ? "This email verification link has expired. Please request a new one by trying to log in."
              : "This password reset link has expired. Please request a new one."
          )
        } else if (error.code === 'auth/invalid-action-code') {
          setError(
            mode === 'verifyEmail'
              ? "This email verification link is invalid. Please request a new one by trying to log in."
              : "This password reset link is invalid. Please request a new one."
          )
        } else {
          setError(
            mode === 'verifyEmail'
              ? "Unable to verify email link. Please try again."
              : "Unable to verify password reset link. Please try again."
          )
        }
        setIsVerifying(false)
      }
    }

    verifyCode()
  }, [actionCode, mode])

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault()
    
    // Validation
    if (!newPassword.trim()) {
      setError("Please enter a new password")
      return
    }
    
    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters long")
      return
    }
    
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match")
      return
    }
    
    if (!actionCode) {
      setError("Invalid reset code")
      return
    }

    setIsLoading(true)
    setError("")
    
    try {
      console.log("🔄 Resetting password for:", userEmail)
      await confirmPasswordReset(auth, actionCode, newPassword)
      console.log("✅ Password reset successful")
      setIsSuccess(true)
      toast.success("Password changed successfully!")
    } catch (error: any) {
      console.error("❌ Error resetting password:", error)
      if (error.code === 'auth/weak-password') {
        setError("Password is too weak. Please choose a stronger password.")
      } else if (error.code === 'auth/expired-action-code') {
        setError("This password reset link has expired. Please request a new one.")
      } else {
        setError("Failed to reset password. Please try again.")
      }
    } finally {
      setIsLoading(false)
    }
  }

  // Loading state while verifying code
  if (isVerifying) {
    return (
      <div className="min-h-screen bg-black/20 flex flex-col justify-center py-12 sm:px-6 lg:px-8"
           style={{
             backgroundImage: "url('/img/Login-bg.png')",
             backgroundSize: 'cover',
             backgroundPosition: 'center',
             backgroundRepeat: 'no-repeat'
           }}>
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <div className="flex justify-center">
            <img className="h-12 w-auto" src="/img/EPSA-logo-white.png" alt="EPSA" />
          </div>
          <div className="mt-8 bg-black/20 backdrop-blur-md border border-white/20 shadow-xl rounded-lg">
            <div className="px-6 py-8">
              <div className="text-center">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white mx-auto"></div>
                <p className="mt-4 text-white">
                  {isVerifyEmailMode ? "Verifying email link..." : "Verifying password reset link..."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-black/20 flex flex-col justify-center py-12 sm:px-6 lg:px-8"
         style={{
           backgroundImage: "url('/img/Login-bg.png')",
           backgroundSize: 'cover',
           backgroundPosition: 'center',
           backgroundRepeat: 'no-repeat'
         }}>
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <img className="h-12 w-auto" src="/img/EPSA-logo-white.png" alt="EPSA" />
        </div>

        <div className="mt-8 bg-black/20 backdrop-blur-md border border-white/20 shadow-xl rounded-lg">
          <div className="flex flex-col gap-2 p-6 md:p-8">
            {error ? (
              // Error State
              <div className="text-center">
                <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
                <h2 className="text-xl font-semibold text-white mb-2">
                  {isVerifyEmailMode ? "Email Verification Failed" : "Password Reset Failed"}
                </h2>
                <Alert className="mb-6 border-red-300/50 bg-red-500/20 backdrop-blur-sm">
                  <AlertDescription className="text-red-100">
                    {error}
                  </AlertDescription>
                </Alert>
                <Link to="/auth/login">
                  <Button variant="outline" className="w-full border-white/30 text-white hover:bg-white/10">
                    Back to Login
                  </Button>
                </Link>
              </div>
            ) : isSuccess ? (
              // Success State
              <div className="text-center">
                <CheckCircle className="h-12 w-12 text-green-400 mx-auto mb-4" />
                <h2 className="text-xl font-semibold text-white mb-2">
                  {isVerifyEmailMode ? "Email Verified Successfully!" : "Password Changed Successfully!"}
                </h2>
                <p className="text-white/80 mb-6">
                  {isVerifyEmailMode
                    ? `Your email ${userEmail ? `(${userEmail}) ` : ""}is verified. You can now log in to EPSA.`
                    : "Your password has been updated. You can now log in with your new password."}
                </p>
                <Link to="/auth/login">
                  <Button className="w-full bg-primary hover:bg-primary/90 text-white backdrop-blur-sm">
                    Back to Login
                  </Button>
                </Link>
              </div>
            ) : (
              // Password Reset Form
              <div className="flex-1 outline-none">
                <div className="flex flex-col gap-6">
                  <div className="flex flex-col items-center text-center">
                    <h1 className="text-2xl font-bold text-white">Reset Your Password</h1>
                    <p className="text-gray-200 text-balance">for {userEmail}</p>
                  </div>

                <form onSubmit={handlePasswordReset} className="flex flex-col gap-6">
                  {/* New Password Field */}
                  <div className="grid gap-3">
                    <Label htmlFor="newPassword" className="flex items-center gap-2 text-sm leading-none font-medium select-none text-white">
                      New Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="newPassword"
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="pr-10 bg-white/10 border-white/20 text-white placeholder:text-gray-400 focus:border-white/40"
                        placeholder="Enter new password"
                        required
                      />
                      <button
                        type="button"
                        className="absolute inset-y-0 right-0 pr-3 flex items-center"
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4 text-white/60" />
                        ) : (
                          <Eye className="h-4 w-4 text-white/60" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Confirm Password Field */}
                  <div className="grid gap-3">
                    <Label htmlFor="confirmPassword" className="flex items-center gap-2 text-sm leading-none font-medium select-none text-white">
                      Re-enter Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="confirmPassword"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="pr-10 bg-white/10 border-white/20 text-white placeholder:text-gray-400 focus:border-white/40"
                        placeholder="Confirm new password"
                        required
                      />
                      <button
                        type="button"
                        className="absolute inset-y-0 right-0 pr-3 flex items-center"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4 text-white/60" />
                        ) : (
                          <Eye className="h-4 w-4 text-white/60" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Password Requirements */}
                  <div className="text-xs text-white/60">
                    Password must be at least 6 characters long
                  </div>

                  {/* Change Password Button */}
                  <Button
                    type="submit"
                    disabled={isLoading}
                    className="w-full bg-primary text-white border-0 shadow-xs hover:bg-primary/90 h-9 px-4 py-2"
                  >
                    {isLoading ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                        Changing Password...
                      </>
                    ) : (
                      "Change Password"
                    )}
                  </Button>

                  {/* Back to Login Link */}
                  <div className="text-center mt-4">
                    <Link 
                      to="/auth/login" 
                      className="text-sm text-white/80 hover:text-white"
                    >
                      Back to Login
                    </Link>
                  </div>
                </form>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
} 