import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";

export default function NotFoundPage() {
    const navigate = useNavigate();

    const handleGoHome = () => {
        navigate("/map");
    };

    const handleGoBack = () => {
        navigate(-1);
    };

    return (
        <div className="flex min-h-svh flex-col items-center justify-center p-4 md:p-6"
            style={{
                backgroundImage: 'url("/img/Login-bg.png")',
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat'
            }}>
            <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0 max-w-3xl">
                <CardContent className="grid p-0 md:grid-cols-2">
                    <div className="p-4 md:p-8 flex flex-col justify-between items-start h-full bg-black/40 rounded-l-lg">
                        <div>
                            <h1 className="text-6xl font-extrabold mb-4 text-white drop-shadow">404</h1>
                            <h2 className="text-2xl font-bold mb-4 text-white drop-shadow">Page Not Found</h2>
                            <p className="text-lg text-gray-100 mb-4 font-medium leading-relaxed">
                                Oops! The page you're looking for doesn't exist. It might have been moved, deleted, or you are at the wrong URL.
                            </p>
                            <br />
                            <p className="text-gray-300 mb-4 text-base">
                                Don't worry, you can easily get back on track by going to the map or using the back button.
                            </p>
                        </div>
                        <div className="w-full flex flex-col gap-3 mt-6">
                            <Button
                                className="w-full md:w-auto text-base font-semibold shadow-lg"
                                onClick={handleGoHome}
                            >
                                Go to Map
                            </Button>
                            <Button
                                variant="outline"
                                className="w-full md:w-auto text-base font-semibold shadow-lg bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                                onClick={handleGoBack}
                            >
                                Go Back
                            </Button>
                        </div>
                    </div>

                    <div className="hidden md:block">
                        <img
                            src="/img/error-img.webp"
                            alt="404 Error"
                            className="w-full object-cover rounded-lg shadow-lg md:h-full md:w-auto md:max-w-md md:rounded-none md:shadow-none"
                        />
                    </div>
                </CardContent>
            </Card>
            <footer className="mt-6 text-center text-gray-400 text-xs w-full">
                © {new Date().getFullYear()} CIR Inc. All rights reserved.
                <br />
                <a href="/privacy-policy" className="text-blue-200 hover:underline">Privacy Policy</a> |{" "}
                <a href="/terms-and-conditions" className="text-blue-200 hover:underline">Terms of Service</a>
            </footer>
        </div>
    );
} 