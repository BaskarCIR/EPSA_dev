import { LoginForm } from "@/components/login-form"

export default function LoginPage() {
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
        <LoginForm />
      </div>
    </div>
  )
}
