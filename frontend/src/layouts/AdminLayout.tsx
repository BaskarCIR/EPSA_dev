import { Link, useLocation, useNavigate } from "react-router-dom";
import { SuspenseOutlet } from "@/components/SuspenseOutlet";
import { RoleGuard } from "@/components/role-guard";
import { UserRole } from "@/lib/roles";
import usePageView from '@/hooks/usePageView';
import {
  SidebarProvider,
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  SidebarFooter,
} from "@/components/ui/sidebar";
import {
  LayoutDashboard,
  Users,
  Building2,
  CreditCard,
  FileText,
  Send,
  ArrowLeft,
  Package,
  Bell,
  Settings,
  BarChart3,
  DollarSign,
  Database,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

const adminMenu = [
  { label: "Dashboard", path: "/admin", icon: LayoutDashboard },
  { label: "Analytics", path: "/admin/analytics", icon: BarChart3 },
  { label: "API Credits", path: "/admin/api-credits", icon: Database },
  { label: "Finance", path: "/admin/finance", icon: DollarSign },
  { label: "Users", path: "/admin/users", icon: Users },
  { label: "Organizations", path: "/admin/organizations", icon: Building2 },
  { label: "Subscriptions", path: "/admin/subscriptions", icon: CreditCard },
  { label: "Plans", path: "/admin/plans", icon: Package },
  { label: "In-app notices", path: "/admin/notices", icon: Bell },
  { label: "Reports", path: "/admin/reports", icon: FileText },
  { label: "Send Updates", path: "/admin/updates", icon: Send },
];

export default function AdminLayout() {
  usePageView();
  const location = useLocation();
  const navigate = useNavigate();

  // Check if current path matches menu item (handles nested routes)
  const isActive = (path: string) => {
    if (path === "/admin") {
      return location.pathname === "/admin";
    }
    return location.pathname.startsWith(path);
  };

  return (
    <RoleGuard allowedRoles={[UserRole.SUPER_ADMIN]}>
      <SidebarProvider className="flex h-screen">
        <Sidebar className="border-r">
          <SidebarHeader className="border-b">
            <div className="h-14 flex items-center justify-between px-4">
              <div className="flex items-center gap-2">
                <Settings className="h-5 w-5 text-primary" />
                <span className="font-bold text-lg">Admin Panel</span>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent className="px-2 py-4">
            <SidebarMenu>
              {adminMenu.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path);
                return (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${
                        active
                          ? "bg-primary/10 text-primary font-medium"
                          : "hover:bg-muted"
                      }`}
                    >
                      <Link to={item.path}>
                        <Icon className={`h-4 w-4 ${active ? "text-primary" : "text-muted-foreground"}`} />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarContent>
          <SidebarFooter className="border-t p-4">
            <Button
              variant="outline"
              className="w-full justify-start gap-2"
              onClick={() => navigate("/dashboard")}
            >
              <ArrowLeft className="h-4 w-4" />
              Back to App
            </Button>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="flex flex-col bg-muted/30">
          <div className="flex h-14 items-center gap-4 border-b bg-background px-4 shrink-0">
            <SidebarTrigger className="md:hidden" />
            <Separator orientation="vertical" className="h-6 md:hidden" />
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">Admin</span>
              <span className="text-muted-foreground">/</span>
              <span className="text-sm font-medium capitalize">
                {location.pathname === "/admin"
                  ? "Dashboard"
                  : location.pathname.split("/").pop()?.replace(/-/g, " ")}
              </span>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-6">
            <SuspenseOutlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </RoleGuard>
  );
}
