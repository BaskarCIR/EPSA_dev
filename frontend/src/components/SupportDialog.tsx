import React, { useState, useEffect, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/auth-context';
import { toast } from 'sonner';
import { Loader2, X, Image as ImageIcon, Upload } from 'lucide-react';

export interface SupportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  errorContext?: {
    errorType?: string;
    errorMessage?: string;
    errorTitle?: string;
    userMessage?: string;
    timestamp?: string;
    userAgent?: string;
    url?: string;
    actions?: string;
  };
  defaultSubject?: string;
  defaultMessage?: string;
}

export function SupportDialog({
  open,
  onOpenChange,
  errorContext,
  defaultMessage,
}: SupportDialogProps) {
  const { user } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [attachedImages, setAttachedImages] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    company: '',
    message: '',
  });

  // Initialize form with user data when dialog opens
  useEffect(() => {
    if (open) {
      const userEmail = user?.email || '';
      const displayName = user?.displayName || '';
      const nameParts = displayName.split(' ');
      
      setFormData({
        firstName: nameParts[0] || '',
        lastName: nameParts.slice(1).join(' ') || '',
        email: userEmail,
        company: '',
        message: defaultMessage || '',
      });
      setAttachedImages([]);
    }
  }, [open, user, defaultMessage]);

  // Build the message with error context if available
  const buildMessage = (userMessage: string): string => {
    if (!errorContext) {
      return userMessage;
    }

    let message = userMessage;
    
    if (message) {
      message += '\n\n';
    }

    message += '--- Error Details ---\n';
    if (errorContext.errorType) {
      message += `Error Type: ${errorContext.errorType}\n`;
    }
    if (errorContext.errorTitle) {
      message += `Error Title: ${errorContext.errorTitle}\n`;
    }
    if (errorContext.userMessage) {
      message += `User Message: ${errorContext.userMessage}\n`;
    }
    if (errorContext.errorMessage) {
      message += `Technical Error: ${errorContext.errorMessage}\n`;
    }
    if (errorContext.timestamp) {
      message += `Timestamp: ${errorContext.timestamp}\n`;
    }
    if (errorContext.url) {
      message += `URL: ${errorContext.url}\n`;
    }
    if (errorContext.userAgent) {
      message += `User Agent: ${errorContext.userAgent}\n`;
    }
    if (errorContext.actions) {
      message += `Available Actions: ${errorContext.actions}\n`;
    }

    return message;
  };
 
  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const validFiles: File[] = [];
    const maxSize = 5 * 1024 * 1024; // 5MB
    const maxFiles = 5;

    if (attachedImages.length + files.length > maxFiles) {
      toast.error(`You can only attach up to ${maxFiles} images.`);
      return;
    }

    files.forEach((file) => {
      if (!file.type.startsWith('image/')) {
        toast.error(`${file.name} is not a valid image file.`);
        return;
      }
      if (file.size > maxSize) {
        toast.error(`${file.name} is too large. Maximum size is 5MB.`);
        return;
      }
      validFiles.push(file);
    });

    if (validFiles.length > 0) {
      setAttachedImages((prev) => [...prev, ...validFiles]);
      toast.success(`${validFiles.length} image(s) added.`);
    }

    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeImage = (index: number) => {
    setAttachedImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
      
      // If there are images, use FormData; otherwise use JSON
      if (attachedImages.length > 0) {
        const formDataToSend = new FormData();
        formDataToSend.append('firstName', formData.firstName);
        formDataToSend.append('lastName', formData.lastName);
        formDataToSend.append('email', formData.email);
        if (formData.company) {
          formDataToSend.append('company', formData.company);
        }
        formDataToSend.append('message', buildMessage(formData.message));
        
        // Append images
        attachedImages.forEach((image) => {
          formDataToSend.append(`images`, image);
        });

        const response = await fetch(`${API_BASE_URL}/contact/submit`, {
          method: 'POST',
          body: formDataToSend,
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({ detail: 'Failed to submit support request' }));
          throw new Error(errorData.detail || 'Failed to submit support request');
        }

        const data = await response.json();
        toast.success(data.message || 'Thank you for contacting us! We\'ll get back to you within 24-48 hours.');
      } else {
        // No images, use JSON
        const response = await fetch(`${API_BASE_URL}/contact/submit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            company: formData.company || undefined,
            message: buildMessage(formData.message),
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({ detail: 'Failed to submit support request' }));
          throw new Error(errorData.detail || 'Failed to submit support request');
        }

        const data = await response.json();
        toast.success(data.message || 'Thank you for contacting us! We\'ll get back to you within 24-48 hours.');
      }

      onOpenChange(false);
      
      // Reset form
      setFormData({
        firstName: '',
        lastName: '',
        email: '',
        company: '',
        message: '',
      });
      setAttachedImages([]);
    } catch (error: any) {
      console.error('Error submitting support request:', error);
      toast.error(error.message || 'Failed to submit support request. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>
            {errorContext ? 'Report Error to Support' : 'Contact Support'}
          </DialogTitle>
          <DialogDescription>
            {errorContext
              ? 'Please provide additional details about the error you encountered. Error information has been automatically included.'
              : 'Fill out the form below and we\'ll get back to you within 24-48 hours.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="firstName">
                First Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="firstName"
                name="firstName"
                value={formData.firstName}
                onChange={handleInputChange}
                required
                disabled={isSubmitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName">
                Last Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="lastName"
                name="lastName"
                value={formData.lastName}
                onChange={handleInputChange}
                required
                disabled={isSubmitting}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">
              Email <span className="text-destructive">*</span>
            </Label>
            <Input
              id="email"
              name="email"
              type="email"
              value={formData.email}
              onChange={handleInputChange}
              required
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company">Company (Optional)</Label>
            <Input
              id="company"
              name="company"
              value={formData.company}
              onChange={handleInputChange}
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="message">
              Message <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="message"
              name="message"
              value={formData.message}
              onChange={handleInputChange}
              required
              disabled={isSubmitting}
              rows={6}
              placeholder={
                errorContext
                  ? 'Please provide any additional context about what you were trying to do when this error occurred...'
                  : 'Please describe your support request or question...'
              }
            />
            {errorContext && (
              <p className="text-xs text-muted-foreground">
                Error details will be automatically included with your message.
              </p>
            )}
          </div>
          
          {/* Image Upload Section */}
          <div className="space-y-2">
            <Label htmlFor="images">Attach Images (Optional)</Label>
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                id="images"
                accept="image/*"
                multiple
                onChange={handleImageSelect}
                disabled={isSubmitting}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSubmitting || attachedImages.length >= 5}
                className="w-full"
              >
                <Upload className="mr-2 h-4 w-4" />
                {attachedImages.length >= 5 ? 'Maximum 5 images' : 'Add Images'}
              </Button>
              {attachedImages.length > 0 && (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  {attachedImages.map((image, idx) => (
                    <div
                      key={idx}
                      className="relative group border rounded-md p-2 bg-muted"
                    >
                      <div className="flex items-center gap-2">
                        <ImageIcon className="h-4 w-4 text-muted-foreground" />
                        <span className="text-xs truncate flex-1">{image.name}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          onClick={() => removeImage(idx)}
                          disabled={isSubmitting}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {(image.size / 1024).toFixed(1)} KB
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                You can attach up to 5 images (max 5MB each). Supported formats: JPG, PNG, GIF, WebP
              </p>
            </div>
          </div>
          
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Submit
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
