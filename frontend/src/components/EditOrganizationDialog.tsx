import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Search, Trash2 } from "lucide-react";
import { validateOrganizationName } from "@/schemas/userProfile";
import { emailSchema } from "@/schemas/email";

interface OrganizationForm {
  name?: string;
  isActive?: boolean;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
}

interface OrgAdminUser {
  userId: string;
  name: string;
  email: string;
}

interface EditOrganizationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organization: OrganizationForm | null;
  onSave: (form: OrganizationForm) => Promise<void>;
  saving?: boolean;
  showOrgAdmins?: boolean;
  orgAdmins?: OrgAdminUser[];
  onAddOrgAdmin?: (user: { userId: string; name: string; email: string }) => Promise<void>;
  onRemoveOrgAdmin?: (userId: string) => Promise<void>;
  orgAdminSearchQuery?: string;
  onOrgAdminSearch?: (query: string) => void;
  orgAdminSearchResults?: Array<{ userId: string; name: string; email: string }>;
  searchingOrgAdmins?: boolean;
  addingOrgAdmin?: string;
}

export function EditOrganizationDialog({
  open,
  onOpenChange,
  organization,
  onSave,
  saving = false,
  showOrgAdmins = false,
  orgAdmins = [],
  onAddOrgAdmin,
  onRemoveOrgAdmin,
  orgAdminSearchQuery = "",
  onOrgAdminSearch,
  orgAdminSearchResults = [],
  searchingOrgAdmins = false,
  addingOrgAdmin,
}: EditOrganizationDialogProps) {
  const [form, setForm] = useState<OrganizationForm>({
    name: organization?.name || "",
    isActive: organization?.isActive ?? true,
    contactEmail: organization?.contactEmail || "",
    contactPhone: organization?.contactPhone || "",
    address: organization?.address || "",
  });
  const [nameError, setNameError] = useState<string | null>(null);
  const [contactEmailError, setContactEmailError] = useState<string | null>(null);

  // Update form when organization changes
  useEffect(() => {
    if (organization) {
      setForm({
        name: organization.name || "",
        isActive: organization.isActive ?? true,
        contactEmail: organization.contactEmail || "",
        contactPhone: organization.contactPhone || "",
        address: organization.address || "",
      });
      setNameError(null);
      setContactEmailError(null);
    }
  }, [organization, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nameCheck = validateOrganizationName(form.name || "");
    if (!nameCheck.ok) {
      setNameError(nameCheck.message);
      return;
    }
    setNameError(null);

    if (form.contactEmail?.trim()) {
      const emailCheck = emailSchema.safeParse(form.contactEmail.trim());
      if (!emailCheck.success) {
        setContactEmailError(emailCheck.error.issues[0]?.message ?? "Invalid email.");
        return;
      }
    }
    setContactEmailError(null);

    await onSave({
      ...form,
      name: nameCheck.value,
      contactEmail: form.contactEmail?.trim() || "",
      contactPhone: form.contactPhone?.trim() || "",
      address: form.address?.trim() || "",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Organization</DialogTitle>
          <DialogDescription>Update organization details</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-sm font-medium">Name *</label>
            <Input
              value={form.name || ""}
              onChange={(e) => {
                setForm({ ...form, name: e.target.value });
                if (nameError) setNameError(null);
              }}
              aria-invalid={!!nameError}
              required
            />
            {nameError ? (
              <p className="text-sm text-destructive mt-1" role="alert">{nameError}</p>
            ) : null}
          </div>
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium">Active Status</label>
            <Switch
              checked={form.isActive ?? true}
              onCheckedChange={(checked) => setForm({ ...form, isActive: checked })}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Contact Email</label>
            <Input
              type="email"
              value={form.contactEmail || ""}
              onChange={(e) => {
                setForm({ ...form, contactEmail: e.target.value });
                if (contactEmailError) setContactEmailError(null);
              }}
              aria-invalid={!!contactEmailError}
            />
            {contactEmailError ? (
              <p className="text-sm text-destructive mt-1" role="alert">{contactEmailError}</p>
            ) : null}
          </div>
          <div>
            <label className="text-sm font-medium">Contact Phone</label>
            <Input
              value={form.contactPhone || ""}
              onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Address</label>
            <Input
              value={form.address || ""}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>

          {/* Org Admins Section */}
          {showOrgAdmins && (
            <div className="border-t pt-4 space-y-4">
              <div>
                <Label className="text-base font-semibold mb-2 block">Org Admins</Label>
                <p className="text-sm text-muted-foreground mb-3">
                  Manage organization administrators who can access the organization management page.
                </p>

                {/* Current Org Admins */}
                {orgAdmins.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">No org admins assigned</p>
                ) : (
                  <div className="space-y-2 mb-4">
                    {orgAdmins.map((admin) => (
                      <div
                        key={admin.userId}
                        className="flex items-center justify-between p-3 border rounded-lg"
                      >
                        <div>
                          <p className="font-medium">{admin.name}</p>
                          <p className="text-sm text-muted-foreground">{admin.email}</p>
                        </div>
                        {onRemoveOrgAdmin && (
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            onClick={() => onRemoveOrgAdmin(admin.userId)}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4 mr-1" />
                            Remove
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Add New Org Admin */}
                {onAddOrgAdmin && onOrgAdminSearch && (
                  <div className="space-y-2">
                    <Label>Search by Email</Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          placeholder="Type email to search (min 3 characters)..."
                          value={orgAdminSearchQuery}
                          onChange={(e) => onOrgAdminSearch(e.target.value)}
                          className="pl-9"
                        />
                      </div>
                    </div>

                    {/* Search Results */}
                    {orgAdminSearchQuery.length >= 3 && (
                      <div className="border rounded-lg max-h-60 overflow-y-auto">
                        {searchingOrgAdmins ? (
                          <div className="p-4 text-center text-sm text-muted-foreground">
                            Searching...
                          </div>
                        ) : orgAdminSearchResults.length === 0 ? (
                          <div className="p-4 text-center text-sm text-muted-foreground">
                            No users found
                          </div>
                        ) : (
                          <div className="divide-y">
                            {orgAdminSearchResults.map((user) => (
                              <div
                                key={user.userId}
                                className="flex items-center justify-between p-3 hover:bg-muted/50 cursor-pointer"
                                onClick={() => onAddOrgAdmin(user)}
                              >
                                <div>
                                  <p className="font-medium">{user.name}</p>
                                  <p className="text-sm text-muted-foreground">{user.email}</p>
                                </div>
                                <Button
                                  size="sm"
                                  type="button"
                                  disabled={addingOrgAdmin === user.userId}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onAddOrgAdmin(user);
                                  }}
                                >
                                  {addingOrgAdmin === user.userId ? "Adding..." : "Add"}
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

