import { NavLink, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  LayoutDashboard,
  PackageCheck,
  ScanLine,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/common/BrandLogo";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  badge?: number;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const { profile, unreadCount } = useApp();
  const navigate = useNavigate();

  const workspaceNav: NavItem[] = [
    { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { to: "/vault", label: "Receipt Vault", icon: PackageCheck },
    { to: "/scanner", label: "Smart Scanner", icon: ScanLine },
    { to: "/warranty", label: "Warranty & Returns", icon: ShieldCheck },
    {
      to: "/notifications",
      label: "Reminders & Notifications",
      icon: Bell,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
  ];

  const insightsNav: NavItem[] = [
    { to: "/analytics", label: "Purchase Analytics", icon: BarChart3 },
  ];

  const preferencesNav: NavItem[] = [
    { to: "/settings", label: "Settings", icon: Settings },
  ];

  const initials = profile.fullName
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const renderGroup = (title: string, items: NavItem[]) => (
    <div className="flex flex-col gap-1">
      <p className="px-3 pb-1 text-[11px] font-medium tracking-[0.02em] text-[#dafbea]/80">
        {title}
      </p>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onCloseMobile}
            className={({ isActive }) =>
              cn(
                "btn-press group flex h-10 items-center justify-between rounded-[8px] px-3 text-[13.5px] font-medium transition-colors",
                isActive
                  ? "border-l-2 border-[#00b571] bg-white/12 text-white"
                  : "border-l-2 border-transparent text-white/90 hover:bg-white/8 hover:text-white"
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    size={19}
                    className={cn(
                      "shrink-0 transition-colors",
                      isActive ? "text-[#00b571]" : "text-[#dafbea]"
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[#00b571] text-[11px] font-semibold tabular-nums text-[#0b1215]">
                    {item.badge}
                  </span>
                )}
              </>
            )}
          </NavLink>
        );
      })}
    </div>
  );

  const sidebarBody = (
    <div className="flex h-full w-[280px] flex-col justify-between border-r border-[#1a472a] bg-[var(--bg-sidebar)] text-white">
      <div className="flex flex-col gap-6 overflow-y-auto p-5">
        <div className="flex items-center justify-between border-b border-white/15 pb-4">
          <button
            type="button"
            onClick={() => {
              navigate("/dashboard");
              onCloseMobile();
            }}
            className="flex items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-[#00b571]"
          >
            <BrandLogo size="md" variant="on-dark" />
            <div className="min-w-0">
              <p className="text-[18px] font-semibold leading-tight text-white">Recipio</p>
              <p className="text-[11px] leading-tight text-[#d8fbe9]">
                Every Purchase. Always Protected.
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] text-[#dafbea] hover:bg-white/10 lg:hidden"
          >
            <X size={18} />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="flex flex-col gap-6">
          {renderGroup("Workspace", workspaceNav)}
          {renderGroup("Insights", insightsNav)}
          {renderGroup("Preferences", preferencesNav)}
        </nav>
      </div>

      <div className="border-t border-white/15 p-4">
        <NavLink
          to="/settings"
          onClick={onCloseMobile}
          className="btn-press flex items-center gap-3 rounded-[8px] p-2 transition-colors hover:bg-white/10"
        >
          {profile.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={profile.fullName}
              className="size-9 rounded-full object-cover shrink-0 border border-white/25"
            />
          ) : (
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#00b571] text-[13px] font-semibold text-[#0b1215]">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-[14px] font-medium text-white">{profile.fullName}</p>
            <p className="truncate text-[12px] text-[#dcfbeb]/85">{profile.email}</p>
          </div>
        </NavLink>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block lg:sticky lg:top-0 lg:h-dvh lg:shrink-0">
        {sidebarBody}
      </aside>

      {/* Mobile & Tablet drawer sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#0b1215]/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full transition-transform duration-200">
            {sidebarBody}
          </div>
        </div>
      )}
    </>
  );
}
