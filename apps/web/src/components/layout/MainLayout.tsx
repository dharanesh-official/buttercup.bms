import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  Users,
  Building2,
  Calendar,
  FolderKanban,
  MessageSquare,
  ShieldCheck,
  Receipt,
  Landmark,
  LogOut,
  Menu,
  X
} from 'lucide-react';

export const MainLayout: React.FC = () => {
  const { profile, signOut, isSuperAdmin, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const navigate = useNavigate();

  const handleSignOut = async () => {
    queryClient.clear();
    await signOut();
    navigate('/login');
  };

  const navItems = [
    { name: 'Dashboard', path: '/', icon: LayoutDashboard },
    { name: 'Events', path: '/events', icon: FolderKanban },
    { name: 'Calendar', path: '/calendar', icon: Calendar },
    { name: 'Artists', path: '/artists', icon: Users },
    { name: 'Venues', path: '/venues', icon: Building2 },
    { name: 'BCE Finance', path: '/finance', icon: Landmark },
    { name: 'Self Feedback', path: '/feedback', icon: MessageSquare },
  ];

  if (isAdmin) {
    navItems.push({
      name: isSuperAdmin ? 'User Management & Audit' : 'Staff Management',
      path: '/users',
      icon: ShieldCheck
    });
    navItems.push({
      name: 'Invoice Management',
      path: '/invoices',
      icon: Receipt
    });
  }

  return (
    <div className="min-h-screen bg-[#F8F8F8] flex flex-col md:flex-row">
      {/* Mobile Top Header */}
      <div className="md:hidden bg-white border-b border-[#E5E7EB] px-4 py-3 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded bg-[#C62828] text-white flex items-center justify-center font-bold text-sm">
            B
          </div>
          <span className="font-semibold text-sm text-[#222222]">Buttercup Events</span>
        </div>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-1 rounded text-[#6B7280] hover:text-[#222222]"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-60 bg-white border-r border-[#E5E7EB] flex flex-col justify-between transform transition-transform duration-150 ease-in-out md:translate-x-0 md:static ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          {/* Brand Header */}
          <div className="h-14 border-b border-[#E5E7EB] px-5 flex items-center gap-3">
            <div className="w-7 h-7 rounded bg-[#C62828] text-white flex items-center justify-center font-bold text-sm">
              B
            </div>
            <div>
              <div className="font-bold text-sm text-[#222222] tracking-tight leading-none">
                Buttercup Events
              </div>
              <div className="text-[10px] text-[#6B7280] mt-0.5">Management Portal</div>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="p-3 space-y-1">
            {navItems.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/'}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-sm transition-colors ${
                    isActive
                      ? 'bg-[#FEF2F2] text-[#C62828] font-semibold border-l-2 border-[#C62828]'
                      : 'text-[#4B5563] hover:bg-[#F8F8F8] hover:text-[#222222]'
                  }`
                }
              >
                <item.icon className="w-4 h-4 shrink-0" />
                <span>{item.name}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        {/* User Footer */}
        <div className="p-3 border-t border-[#E5E7EB] bg-white">
          <div className="px-3 py-2 mb-2 bg-[#F8F8F8] rounded-sm">
            <div className="text-xs font-medium text-[#222222] truncate">
              {profile?.full_name || 'Operator'}
            </div>
            <div className="text-[11px] text-[#6B7280] flex items-center justify-between">
              <span>
                {profile?.role === 'SUPER_ADMIN'
                  ? 'Super Administrator'
                  : profile?.role === 'ADMIN'
                  ? 'Administrator'
                  : 'Staff User'}
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            </div>
          </div>
          <button
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#6B7280] hover:text-[#C62828] hover:bg-[#FEF2F2] rounded-sm transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto p-4 md:p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
};
