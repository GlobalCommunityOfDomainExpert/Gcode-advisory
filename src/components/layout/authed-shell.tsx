"use client";

import { ReactNode, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { MessageSquarePlus } from "lucide-react";
import { Icon } from "@/components/atoms";
import { FeedbackDialog } from "@/components/molecules";
import { ProfileMenu, ProfileMenuUser } from "./profile-menu";
import { AppShell } from "./app-shell";
import { Navbar, NavLink } from "./navbar";
import { NotifItem, NotifMenu } from "./notif-menu";
import { Sidebar, SidebarLink } from "./sidebar";

export interface AuthedShellProps {
  user: ProfileMenuUser;
  email?: string;
  /** Right-aligned navbar links (e.g. "Find an expert"). */
  links?: NavLink[];
  sidebarLinks: SidebarLink[];
  /** Shows the completion card in the sidebar while below 100. */
  profileCompletion?: number;
  notifications?: NotifItem[];
  onViewProfile?: () => void;
  onSettings?: () => void;
  onRefer?: () => void;
  onLogout?: () => void;
  onNotificationSettings?: () => void;
  /** Lets the page own "read" for the bell (see NotifMenu). */
  onMarkAllNotificationsRead?: () => void;
  /** Force the sidebar off (or on) regardless of the route. Default: decided by `hideSidebarOn`. */
  hideSidebar?: boolean;
  /** Route prefixes that render without a sidebar: focused flows. Default: the call room and checkout. */
  hideSidebarOn?: string[];
  /** Let users shrink the sidebar to an icon rail on desktop (button in the navbar). Remembered in localStorage. Default: true. */
  collapsible?: boolean;
  children: ReactNode;
}

/** Focused flows where navigation would only distract. */
export const FOCUSED_ROUTES = ["/call", "/checkout"];

const STORAGE_KEY = "gcode.sidebar";
const CHANGE_EVENT = "gcode:sidebar";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const readOpen = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "compact";
  } catch {
    return true;
  }
};

/** Sidebar full (true) or compact rail (false), remembered in localStorage. Server render and first paint are always full. */
function useSidebarOpen(): [boolean, () => void] {
  const open = useSyncExternalStore(subscribe, readOpen, () => true);
  const toggle = () => {
    try {
      localStorage.setItem(STORAGE_KEY, open ? "compact" : "full");
    } catch {}
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };
  return [open, toggle];
}

const matchesRoute = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/**
 * The default frame for every signed-in advisory page: navbar (bell + account menu with Logout) over a sidebar and
 * the page. Below `lg` the sidebar moves into the navbar's hamburger panel.
 */
export function AuthedShell({
  user,
  email,
  links = [],
  sidebarLinks,
  profileCompletion,
  notifications = [],
  onViewProfile,
  onSettings,
  onRefer,
  onLogout,
  onNotificationSettings,
  onMarkAllNotificationsRead,
  hideSidebar,
  hideSidebarOn = FOCUSED_ROUTES,
  collapsible = true,
  children,
}: AuthedShellProps) {
  const pathname = usePathname() ?? "";
  const showSidebar = !(hideSidebar ?? hideSidebarOn.some((r) => matchesRoute(pathname, r)));
  const [open, toggle] = useSidebarOpen();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const sidebar = <Sidebar variant="bare" links={sidebarLinks} profileCompletion={profileCompletion} />;
  const desktopSidebar = (
    <Sidebar variant="bare" links={sidebarLinks} profileCompletion={profileCompletion} compact={!open} />
  );
  return (
    <AppShell
      navbar={
        <Navbar
          links={links}
          notifications={<NotifMenu items={notifications} onSettingsClick={onNotificationSettings} onMarkAllRead={onMarkAllNotificationsRead} />}
          accountMenu={
            <ProfileMenu
              user={user}
              email={email}
              onViewProfile={onViewProfile}
              onSettings={onSettings}
              onRefer={onRefer}
              onFeedback={() => setFeedbackOpen(true)}
              onLogout={onLogout}
            />
          }
          mobileFooter={showSidebar ? sidebar : undefined}
          sidebarToggle={showSidebar && collapsible ? { open, onToggle: toggle } : undefined}
        />
      }
      sidebar={showSidebar ? desktopSidebar : undefined}
      sidebarCompact={!open}
    >
      {children}
      {/* Same as GCODE Events: a "Send feedback" pill on every signed-in page, kept out of the focused flows */}
      {showSidebar && (
        <button
          type="button"
          onClick={() => setFeedbackOpen(true)}
          className="bg-surface-light text-small text-text-primary border-border-light hover:bg-bg-light focus-visible:ring-primary fixed bottom-4 left-4 z-30 flex items-center gap-2 rounded-full border px-4 py-2 font-medium shadow-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <Icon icon={MessageSquarePlus} size="sm" className="text-secondary" />
          Send feedback
        </button>
      )}
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </AppShell>
  );
}
