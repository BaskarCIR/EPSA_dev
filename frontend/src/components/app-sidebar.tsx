import * as React from "react"
import { Link } from "react-router-dom"
import {
  LifeBuoy,
  Send,
  SquareTerminal,
  Sun,
  Moon,
  Laptop,
  MapPinned,
  FolderOpen,
  FileText,
  MapIcon,
  LayoutTemplate
} from "lucide-react"

import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { useTheme } from "@/contexts/theme-context"
import { useAuth } from "@/contexts/auth-context"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem
} from "@/components/ui/sidebar"
import { SupportDialog } from "@/components/SupportDialog"
import { isCirOrganization, REPORT_BUILDER_PATH } from "@/lib/cirAccess"
export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { theme, setTheme } = useTheme();
  const { user, userRole, organizationId } = useAuth();
  const showCirTools = isCirOrganization(organizationId);
  const [supportDialogOpen, setSupportDialogOpen] = React.useState(false);
  const [feedbackDialogOpen, setFeedbackDialogOpen] = React.useState(false);
  
  const getThemeIcon = () => {
    if (theme === "dark") return Moon;
    if (theme === "light") return Sun;
    return Laptop;
  };
  
  const ThemeIcon = getThemeIcon();
  
  const toggleTheme = () => {
    if (theme === "dark") setTheme("light");
    else if (theme === "light") setTheme("system");
    else setTheme("dark");
  };

  // Function to determine if dark mode is active (including system preference)
  const isDarkMode = () => {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    // For system theme, check the actual system preference
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  };

  // Create user data object from Firebase user
  const userData = user ? {
    name: user.displayName || user.email?.split('@')[0] || 'User',
    email: user.email || '',
    avatar: user.photoURL || '',
    role: userRole || 'DEFAULT'
  } : null;

  // Define navigation items based on user role
  const navMainHome = [
    {
      title: "Dashboard",
      url: "/dashboard",
      icon: SquareTerminal,
      isActive: true,
    },
    {
      title: "Map",
      url: "/map",
      icon: MapPinned,
    },
    {
      title: "County Sentiment",
      url: "/sentiment-map",
      icon: MapIcon,
    }
  ];

  

  const navMainEvaluate = [
    {
      title: "Projects",
      url: "/projects",
      icon: FolderOpen,
    },
    {
      title: "Reports",
      url: "/reports",
      icon: FileText,
    }
  ];

  // Cleantech Industry Resources users only
  const navCirTools = [
    {
      title: "Report Builder",
      url: REPORT_BUILDER_PATH,
      icon: LayoutTemplate,
    }
  ];

  const navSecondary = [
    {
      title: "Support",
      icon: LifeBuoy,
      onClick: () => setSupportDialogOpen(true),
    },
    {
      title: "Feedback",
      icon: Send,
      onClick: () => setFeedbackDialogOpen(true),
    },
  ];

  return (
    <Sidebar
      className="h-screen bg-sidebar text-sidebar-foreground"
      {...props}
    >
      <SidebarHeader className="w-full p-0">
        <Link to="/" className="flex w-full">
          <img
            src={isDarkMode() ? "/img/epsa_icon_white.png" : "/img/epsa_icon_dark.png"}
            alt="EPSA Logo"
            className="w-auto h-20 p-2"
          />
          <div className="flex items-center gap-2 relative">
            <span className="text-2xl leading-none">EPSA</span>
          </div>
        </Link>
      </SidebarHeader>
      
      <SidebarContent>
        <NavMain items={navMainHome} GroupLabel="Home" />
        <NavMain items={navMainEvaluate} GroupLabel="Evaluate" />
        {showCirTools && <NavMain items={navCirTools} GroupLabel="CIR Tools" />}
        
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>
              {/* Theme Switcher */}
              <SidebarMenuItem>
                <SidebarMenuButton onClick={toggleTheme} size="sm">
                  <ThemeIcon />
                  <span>
                    {theme === "dark" ? "Dark Mode" : theme === "light" ? "Light Mode" : "System Theme"}
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              
              {/* Secondary Nav Items */}
              {navSecondary.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton onClick={item.onClick} size="sm">
                    <item.icon />
                    <span>{item.title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {userData && (
        <SidebarFooter>
          <NavUser user={userData} />
        </SidebarFooter>
      )}
      <SupportDialog
        open={supportDialogOpen}
        onOpenChange={setSupportDialogOpen}
        defaultMessage="Please describe your support request:"
      />
      <SupportDialog
        open={feedbackDialogOpen}
        onOpenChange={setFeedbackDialogOpen}
        defaultMessage="Please provide your feedback:"
      />
    </Sidebar>
  )
}
