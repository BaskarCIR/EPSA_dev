import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { TermsAndConditionsContent } from "@/components/TermsAndConditionsContent";

export default function TermsAndConditionsPage() {
    const navigate = useNavigate();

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
            <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0 max-w-4xl w-full">
                <CardContent className="p-6 md:p-8">
                    <div className="mb-6">
                        <h1 className="text-3xl md:text-4xl font-bold mb-4 text-white drop-shadow">
                            Terms and Conditions
                        </h1>
                        <p className="text-gray-300 text-sm mb-6">
                            Last updated: January 20, 2026
                        </p>
                    </div>

                    <div className="overflow-y-auto max-h-[60vh] pr-2 [&_.text-foreground]:!text-white [&_.text-muted-foreground]:!text-gray-300 [&_.prose-a]:!text-blue-200">
                        <TermsAndConditionsContent />
                    </div>

                    <div className="mt-6 flex justify-center">
                        <Button
                            variant="outline"
                            className="text-base font-semibold shadow-lg bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                            onClick={handleGoBack}
                        >
                            Go Back
                        </Button>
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

