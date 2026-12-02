import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useNavigate, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { SupportDialog } from "@/components/SupportDialog";

interface ErrorPageProps {
    title?: string;
    message?: string;
    showRetry?: boolean;
    showHome?: boolean;
    showBack?: boolean;
    retryAction?: () => void;
}

export default function ErrorPage({
    title = "Something went wrong",
    message = "An unexpected error occurred. Please try again or contact support if the problem persists.",
    showRetry = true,
    showHome = true,
    showBack = true,
    retryAction
}: ErrorPageProps) {
    const navigate = useNavigate();
    const location = useLocation();
    const [supportDialogOpen, setSupportDialogOpen] = useState(false);
    const [errorProps, setErrorProps] = useState<ErrorPageProps>({
        title,
        message,
        showRetry,
        showHome,
        showBack,
        retryAction
    });

    useEffect(() => {
        // Parse URL parameters
        const searchParams = new URLSearchParams(location.search);
        const urlTitle = searchParams.get('title');
        const urlMessage = searchParams.get('message');
        const urlShowRetry = searchParams.get('showRetry');
        const urlShowHome = searchParams.get('showHome');
        const urlShowBack = searchParams.get('showBack');

        setErrorProps({
            title: urlTitle || title,
            message: urlMessage || message,
            showRetry: urlShowRetry ? urlShowRetry === 'true' : showRetry,
            showHome: urlShowHome ? urlShowHome === 'true' : showHome,
            showBack: urlShowBack ? urlShowBack === 'true' : showBack,
            retryAction
        });
    }, [location.search, title, message, showRetry, showHome, showBack, retryAction]);

    const handleGoHome = () => {
        navigate("/dashboard");
    };

    const handleGoBack = () => {
        navigate(-1);
    };

    const handleRetry = () => {
        if (retryAction) {
            retryAction();
        } else {
            window.location.reload();
        }
    };

    const handleContactSupport = () => {
        setSupportDialogOpen(true);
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
                            <h1 className="text-4xl font-extrabold mb-4 text-white drop-shadow">⚠️</h1>
                            <h2 className="text-2xl font-bold mb-4 text-white drop-shadow">{errorProps.title}</h2>
                            <p className="text-lg text-gray-100 mb-4 font-medium leading-relaxed">
                                {errorProps.message}
                            </p>
                            <br />
                            <p className="text-gray-300 mb-4 text-base">
                                If you continue to experience issues, please contact our support team at{" "}
                                <a href="mailto:support@epsa.app" className="underline text-blue-200">
                                    support@epsa.app
                                </a>
                            </p>
                        </div>
                        <div className="w-full flex flex-col gap-3 mt-6">
                            {errorProps.showRetry && (
                                <Button
                                    className="w-full md:w-auto text-base font-semibold shadow-lg"
                                    onClick={handleRetry}
                                >
                                    Try Again
                                </Button>
                            )}
                            {errorProps.showHome && (
                                <Button
                                    variant="outline"
                                    className="w-full md:w-auto text-base font-semibold shadow-lg bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                                    onClick={handleGoHome}
                                >
                                    Go to Dashboard
                                </Button>
                            )}
                            {errorProps.showBack && (
                                <Button
                                    variant="outline"
                                    className="w-full md:w-auto text-base font-semibold shadow-lg bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                                    onClick={handleGoBack}
                                >
                                    Go Back
                                </Button>
                            )}
                            <Button
                                variant="ghost"
                                className="w-full md:w-auto text-base font-semibold shadow-lg text-blue-200 hover:text-blue-300"
                                onClick={handleContactSupport}
                            >
                                Contact Support
                            </Button>
                        </div>
                    </div>

                    <div className="hidden md:block">
                        <img
                            src="/img/error-img.webp"
                            alt="Error"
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
            <SupportDialog
                open={supportDialogOpen}
                onOpenChange={setSupportDialogOpen}
                defaultMessage="Please describe the error you encountered:"
            />
        </div>
    );
} 