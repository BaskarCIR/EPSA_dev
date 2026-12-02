import React, { useState } from 'react';
import { AlertTriangle, RefreshCw, Info, Wifi, Server } from 'lucide-react';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { SupportDialog } from '../../../components/SupportDialog';

// Helper function to categorize errors and provide user-friendly messages
const getErrorInfo = (error: string) => {
  const errorLower = error.toLowerCase();
  
  // Network/Connection errors
  if (errorLower.includes('network') || errorLower.includes('connection') || errorLower.includes('fetch')) {
    return {
      type: 'network',
      title: 'Connection Error',
      message: 'Unable to connect to our servers. Please check your internet connection and try again.',
      icon: Wifi,
      actions: ['retry', 'contact']
    };
  }
  
  // Server errors (500, 502, 503, etc.)
  if (errorLower.includes('500') || errorLower.includes('502') || errorLower.includes('503') || errorLower.includes('server')) {
    return {
      type: 'server',
      title: 'Server Temporarily Unavailable',
      message: 'Our servers are experiencing high load or maintenance. Please try again in a few minutes.',
      icon: Server,
      actions: ['retry', 'contact']
    };
  }
  
  // Authentication errors
  if (errorLower.includes('401') || errorLower.includes('unauthorized') || errorLower.includes('token')) {
    return {
      type: 'auth',
      title: 'Authentication Required',
      message: 'Your session has expired. Please log in again to continue.',
      icon: AlertTriangle,
      actions: ['login']
    };
  }
  
  // Permission errors
  if (errorLower.includes('403') || errorLower.includes('forbidden') || errorLower.includes('permission')) {
    return {
      type: 'permission',
      title: 'Access Denied',
      message: 'You don\'t have permission to access this data. Please contact your administrator.',
      icon: AlertTriangle,
      actions: ['contact']
    };
  }
  
  // State not found errors (specific to EPSA)
  if (error.includes('PROCESSING_FAILED')) {
    return {
      type: 'PROCESSING_FAILED',
      title: 'Processing Failed for this Section',
      message: 'This section encountered a processing error and is not available in the report. You may continue viewing other sections.',
      icon: AlertTriangle,
      actions: ['retry', 'contact']
    };
  }
  
  // General processing/feature errors
  if (errorLower.includes('failed') && (errorLower.includes('processing') || errorLower.includes('analysis') || errorLower.includes('section'))) {
    return {
      type: 'processing_error',
      title: 'Processing Error',
      message: 'A processing error occurred. Please try again or contact support if the issue persists.',
      icon: AlertTriangle,
      actions: ['retry', 'contact']
    };
  }
  
  // Request validation errors
  if (errorLower.includes('request.') && errorLower.includes('not found')) {
    return {
      type: 'validation_error',
      title: 'Invalid Request Data',
      message: 'The request contains invalid or missing data. Please check your project settings and try again.',
      icon: AlertTriangle,
      actions: ['retry', 'contact']
    };
  }
  
  // Not found errors
  if (errorLower.includes('404') || errorLower.includes('not found')) {
    return {
      type: 'notfound',
      title: 'Data Not Found',
      message: 'The requested information could not be found. The data may have been moved or deleted.',
      icon: Info,
      actions: ['retry', 'contact']
    };
  }
  
  // Default error
  return {
    type: 'general',
    title: 'Something Went Wrong',
    message: 'We encountered an unexpected error while loading this data. Please try again.',
    icon: AlertTriangle,
    actions: ['retry', 'contact']
  };
};

export interface ErrorDisplayProps {
  error: string;
  onRetry?: () => void;
}

export const ErrorDisplay: React.FC<ErrorDisplayProps> = ({ error, onRetry }) => {
  const errorInfo = getErrorInfo(error);
  const IconComponent = errorInfo.icon;
  const [supportDialogOpen, setSupportDialogOpen] = useState(false);

  const handleRetry = () => {
    if (onRetry) {
      onRetry();
    } else {
      window.location.reload();
    }
  };

  const handleContact = () => {
    setSupportDialogOpen(true);
  };

  // Prepare error context for the support dialog
  const errorContext = {
    errorType: errorInfo.type,
    errorMessage: error,
    errorTitle: errorInfo.title,
    userMessage: errorInfo.message,
    timestamp: new Date().toISOString(),
    userAgent: navigator.userAgent,
    url: window.location.href,
    actions: errorInfo.actions.join(', '),
  };

  const handleLogin = () => {
    // Redirect to login page
    window.location.href = '/auth/login';
  };

  return (
    <div className="flex items-center justify-center min-h-[400px] p-6">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center pb-4">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/20">
            <IconComponent className="h-6 w-6 text-red-600 dark:text-red-400" />
          </div>
          <CardTitle className="text-lg font-semibold">{errorInfo.title}</CardTitle>
          <CardDescription className="text-sm text-muted-foreground">
            {errorInfo.message}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Technical Details (Collapsible) */}
          <details className="group">
            <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground transition-colors">
              Technical Details
            </summary>
            <div className="mt-2 p-3 bg-muted rounded-md">
              <pre className="text-xs text-muted-foreground whitespace-pre-wrap break-words">
                {error}
              </pre>
            </div>
          </details>
          
          {/* Action Buttons */}
          <div className="flex gap-2 justify-center">
            {errorInfo.actions.includes('retry') && (
              <Button 
                onClick={handleRetry} 
                variant="default" 
                size="sm"
                className="flex items-center gap-2"
              >
                <RefreshCw className="h-4 w-4" />
                Try Again
              </Button>
            )}
            
            {errorInfo.actions.includes('refresh') && (
              <Button 
                onClick={() => window.location.reload()} 
                variant="outline" 
                size="sm"
                className="flex items-center gap-2"
              >
                <RefreshCw className="h-4 w-4" />
                Refresh Page
              </Button>
            )}
            
            {errorInfo.actions.includes('login') && (
              <Button 
                onClick={handleLogin} 
                variant="default" 
                size="sm"
              >
                Log In Again
              </Button>
            )}
            
            {errorInfo.actions.includes('contact') && (
              <Button 
                onClick={handleContact} 
                variant="outline" 
                size="sm"
              >
                Contact Support
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
      <SupportDialog
        open={supportDialogOpen}
        onOpenChange={setSupportDialogOpen}
        errorContext={errorContext}
        defaultMessage="Please provide any additional context about what you were trying to do when this error occurred:"
      />
    </div>
  );
};

export default ErrorDisplay; 