import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { LoadingScreen } from '@/components/loading-screen';
import { updateUser } from "@/services/api";
import { doc, getDoc, getFirestore } from 'firebase/firestore';
import { validateUserProfileFields } from '@/schemas/userProfile';
import { clearFieldError, type FieldErrors } from '@/lib/validation';

interface UserFormData {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  organizationName: string;
}

export default function AccountPage() {
  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'firstName' | 'lastName' | 'organizationName'>>({});
  const [userData, setUserData] = useState<UserFormData>({
    firstName: "",
    lastName: "",
    email: "",
    phoneNumber: "",
    organizationName: "",
  });

  useEffect(() => {
    const fetchUserData = async () => {
      if (user) {
        try {
          const db = getFirestore();
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          if (userDoc.exists()) {
            const data = userDoc.data();
            setUserData({
              firstName: data.firstName || "",
              lastName: data.lastName || "",
              email: data.email || "",
              phoneNumber: data.phoneNumber || "",
              organizationName: data.organizationName || "",
            });
          }
        } catch (error) {
          console.error("Error fetching user data:", error);
          toast.error("Failed to load user data");
        }
      }
      setIsLoading(false);
    };

    fetchUserData();
  }, [user]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    const field = name as 'firstName' | 'lastName' | 'organizationName';
    setUserData((prev) => ({
      ...prev,
      [name]: value,
    }));
    setFieldErrors((prev) => clearFieldError(prev, field));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const errors = validateUserProfileFields({
      firstName: userData.firstName,
      lastName: userData.lastName,
      organizationName: userData.organizationName,
      requireOrganization: true,
      requireEmail: false,
    });
    const { email: _e, phoneNumber: _p, ...relevantErrors } = errors;
    setFieldErrors(relevantErrors);
    if (Object.keys(relevantErrors).length > 0) return;

    setIsSaving(true);
    try {
      await updateUser(user.uid, {
        ...userData,
        firstName: userData.firstName.trim(),
        lastName: userData.lastName.trim(),
        organizationName: userData.organizationName.trim(),
      });
      toast.success("Profile updated successfully");
    } catch (error) {
      console.error("Error updating profile:", error);
      toast.error("Failed to update profile");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <LoadingScreen fullScreen={false} />;
  }

  return (
    <div className="container mx-auto py-8">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-bold mb-6">Account Settings</h1>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="firstName">First Name</Label>
              <Input
                id="firstName"
                name="firstName"
                value={userData.firstName}
                onChange={handleInputChange}
                aria-invalid={!!fieldErrors.firstName}
              />
              {fieldErrors.firstName ? (
                <p className="text-sm text-destructive" role="alert">{fieldErrors.firstName}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName">Last Name</Label>
              <Input
                id="lastName"
                name="lastName"
                value={userData.lastName}
                onChange={handleInputChange}
                aria-invalid={!!fieldErrors.lastName}
              />
              {fieldErrors.lastName ? (
                <p className="text-sm text-destructive" role="alert">{fieldErrors.lastName}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                value={userData.email}
                onChange={handleInputChange}
                disabled
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phoneNumber">Phone Number</Label>
              <Input
                id="phoneNumber"
                name="phoneNumber"
                value={userData.phoneNumber}
                onChange={handleInputChange}
                disabled
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="organizationName">Organization Name</Label>
              <Input
                id="organizationName"
                name="organizationName"
                value={userData.organizationName}
                onChange={handleInputChange}
                aria-invalid={!!fieldErrors.organizationName}
              />
              {fieldErrors.organizationName ? (
                <p className="text-sm text-destructive" role="alert">{fieldErrors.organizationName}</p>
              ) : null}
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={isSaving}>
              {isSaving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
} 