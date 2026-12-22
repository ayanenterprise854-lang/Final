import React, { useRef, useState } from 'react';
import {
  Package,
  FileText,
  Users,
  TrendingDown,
  AlertTriangle,
  Award,
  BarChart3,
  Cloud,
  LogOut,
  Layers,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Wine,
  UserCog,
  RotateCcw,
  Percent,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../utils/bengaliUtils';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenUserManagement?: () => void;
  onOpenResetData?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onOpenUserManagement,
  onOpenResetData,
}) => {
  const {
    userProfile,
    activeRole,
    isDemoMode,
    isRootOwner,
    isAdmin,
    isDeliveryStaff,
    logout,
  } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const allNavItems = [
    { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: Layers },
    { id: 'invoices', label: 'বিক্রয় চালান ও ডেলিভারি খাতা', icon: FileText },
    { id: 'products', label: 'পণ্য ও স্টক (কার্টন)', icon: Package },
    { id: 'customers', label: 'বাকী খাতা (লেজার)', icon: Users },
    { id: 'rgb', label: 'আরজিবি বোতল হিসাব', icon: Wine },
    { id: 'expenses', label: 'পরিচালন খরচ', icon: TrendingDown },
    { id: 'damages', label: 'ড্যামেজ রেকর্ড', icon: AlertTriangle },
    { id: 'commissions', label: 'এসআর কমিশন', icon: Award },
    { id: 'discounts', label: 'ডিসকাউন্ট / কমিশন', icon: Percent },
    { id: 'reports', label: 'লাভ-ক্ষতি ও রিপোর্ট', icon: BarChart3 },
  ];

  // Delivery Man only sees RGB Management; Admin & Manager see all tabs
  const navItems = isDeliveryStaff
    ? allNavItems.filter((item) => item.id === 'rgb')
    : allNavItems;

  const roleInfo = activeRole ? ROLE_LABELS[activeRole] : null;

  const scrollLeft = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: -200, behavior: 'smooth' });
    }
  };

  const scrollRight = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: 200, behavior: 'smooth' });
    }
  };

  const handleTabClick = (tabId: string) => {
    setActiveTab(tabId);
    setMobileMenuOpen(false);
  };

  return (
    <header className="bg-slate-900 text-white shadow-xl sticky top-0 z-40 border-b border-slate-800 print:hidden">
      {/* Top Main Bar */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-2 border-b border-slate-800/80">
        {/* Brand & Mobile Hamburger Toggle */}
        <div className="flex items-center gap-2.5">
          {navItems.length > 1 && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-700 transition cursor-pointer"
              title="মেনু খুলুন"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          )}

          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-rose-600 flex items-center justify-center shadow-md shadow-rose-950/40 shrink-0">
            <Package className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
          </div>
          <div>
            <h1 className="text-sm sm:text-lg font-bold tracking-tight text-white flex items-center gap-1.5 sm:gap-2">
              <span className="truncate max-w-[160px] sm:max-w-none text-amber-300">আয়ান এন্টারপ্রাইজ</span>
              <span className={`text-[10px] sm:text-xs border px-1.5 py-0.5 rounded-full font-normal hidden sm:inline-flex items-center gap-1 ${
                isDemoMode
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
              }`}>
                <Cloud className="w-3 h-3" /> {isDemoMode ? 'ডেমো মোড' : 'ক্লাউড সিঙ্ক'}
              </span>
            </h1>
            <p className="text-[10px] sm:text-xs text-slate-300 hidden sm:block">
              সফট ড্রিংক পাইকারি ডিলারশিপ ও ডিপো ইনভেন্টরি
            </p>
          </div>
        </div>

        {/* Right side: Role Badge, User Setup (Root Owner only), Logout */}
        <div className="flex items-center gap-1.5 sm:gap-2.5">
          {isDemoMode ? (
            <>
              <div className="hidden sm:flex flex-col items-end px-2.5 py-1 rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-100 text-[11px]">
                <span className="font-bold leading-tight">ডেমো ইউজার (সকল ক্ষমতা)</span>
                <span className="text-[10px] opacity-85">লগইন ছাড়াই সম্পূর্ণ অ্যাক্সেস</span>
              </div>
              <span className="sm:hidden px-2 py-1 rounded-lg border border-amber-400/40 bg-amber-500/15 text-amber-100 text-[10px] font-bold">
                ডেমো (Full)
              </span>
            </>
          ) : (
            <>
              {roleInfo && (
                <div
                  className={`hidden sm:flex flex-col items-end px-2.5 py-1 rounded-xl border text-[11px] ${roleInfo.badgeClass}`}
                >
                  <span className="font-bold leading-tight">{roleInfo.label}</span>
                  <span className="text-[10px] opacity-85 truncate max-w-[170px]">
                    {userProfile?.email}
                  </span>
                </div>
              )}

              {roleInfo && (
                <span
                  className={`sm:hidden px-2 py-1 rounded-lg border text-[10px] font-bold ${roleInfo.badgeClass}`}
                >
                  {roleInfo.shortLabel}
                </span>
              )}
            </>
          )}

          {!isDemoMode && isRootOwner && onOpenUserManagement && (
            <button
              type="button"
              onClick={onOpenUserManagement}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs shadow-sm transition cursor-pointer"
              title="অ্যাডমিন, ম্যানেজার ও ডেলিভারি ম্যানের জিমেইল নির্ধারণ করুন"
            >
              <UserCog className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">৩ ইউজার সেটআপ</span>
              <span className="sm:hidden">ইউজার</span>
            </button>
          )}

          {isAdmin && onOpenResetData && (
            <button
              type="button"
              onClick={onOpenResetData}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-900/70 hover:bg-rose-600 text-rose-100 hover:text-white border border-rose-500/50 rounded-xl text-xs font-bold shadow-sm transition cursor-pointer"
              title="সব ব্যবসায়িক ডেটা রিসেট করুন"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">সব ডেটা রিসেট</span>
              <span className="sm:hidden">রিসেট</span>
            </button>
          )}

          <button
            type="button"
            onClick={logout}
            className={`flex items-center gap-1 px-2.5 py-1.5 border rounded-xl text-xs font-semibold transition cursor-pointer ${
              isDemoMode
                ? 'bg-amber-500/20 hover:bg-amber-500 text-amber-100 hover:text-slate-950 border-amber-400/50'
                : 'bg-slate-800 hover:bg-rose-600/80 text-slate-200 hover:text-white border-slate-700'
            }`}
            title={isDemoMode ? 'ডেমো থেকে বের হয়ে লগইন পেজে ফিরুন' : 'লগআউট করুন'}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isDemoMode ? 'ডেমো থেকে বের হন' : 'লগআউট'}</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="relative max-w-7xl mx-auto px-2 sm:px-4 flex items-center bg-slate-950/40">
        {navItems.length > 1 && (
          <button
            type="button"
            onClick={scrollLeft}
            className="shrink-0 p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 hover:text-white transition flex items-center justify-center mr-1 shadow-sm border border-slate-700 cursor-pointer"
            title="বামে সরান"
            aria-label="বামে স্ক্রোল করুন"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        <div
          ref={scrollContainerRef}
          className="flex space-x-1.5 overflow-x-auto py-2 scroll-smooth flex-1 touch-pan-x select-none no-scrollbar"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabClick(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-xl whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-md'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/90 bg-slate-900/60'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isActive ? 'text-slate-950' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {navItems.length > 1 && (
          <button
            type="button"
            onClick={scrollRight}
            className="shrink-0 p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 hover:text-white transition flex items-center justify-center ml-1 shadow-sm border border-slate-700 cursor-pointer"
            title="ডানে সরান"
            aria-label="ডানে স্ক্রোল করুন"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && navItems.length > 1 && (
        <div className="md:hidden bg-slate-900 border-b border-slate-700 p-4 space-y-2 shadow-2xl">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 border-b border-slate-800 pb-1">
            সকল মেনু ও অপশন
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabClick(item.id)}
                  className={`flex items-center gap-3 w-full p-2.5 text-xs font-bold rounded-xl transition cursor-pointer ${
                    isActive
                      ? 'bg-amber-500 text-slate-950 shadow-md'
                      : 'text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </header>
  );
};
