import { NavLink, Outlet } from "react-router-dom";
import {
  LayoutDashboard, Package, Thermometer, ShieldCheck,
  Receipt, FileText, LogOut,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

const STAFF = ["clerk", "owner"];

// roles: who sees the link. No roles = everyone.
const nav = [
  { to: "/", label: "Dashboard", urdu: "ڈیش بورڈ", icon: LayoutDashboard, end: true },
  { to: "/intake", label: "Crate Intake", urdu: "مال کی آمد", icon: Package, roles: STAFF },
  { to: "/temperature", label: "Temperature Log", urdu: "درجہ حرارت", icon: Thermometer, roles: STAFF },
  { to: "/gatepass", label: "Gate Pass", urdu: "گیٹ پاس", icon: ShieldCheck, roles: STAFF },
  { to: "/billing", label: "Billing", urdu: "بل", icon: Receipt, roles: STAFF },
  { to: "/history", label: "History & Reports", urdu: "ریکارڈ اور رپورٹیں", icon: FileText },
];

const roleLabel = { clerk: "Clerk desk", owner: "Owner", trader: "Trader" };

export default function Layout() {
  const { user, logout } = useAuth();
  const links = nav.filter((item) => !item.roles || item.roles.includes(user.role));

  return (
    <div className="flex min-h-screen bg-cream">
      <aside className="print:hidden w-64 shrink-0 h-screen sticky top-0 flex flex-col text-white bg-gradient-to-b from-brand-900 to-brand-700">
        <div className="p-5 flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-full overflow-hidden bg-white shadow-md flex items-center justify-center">
            <img
              src="/logo.jpg"
              alt="Zakhira-e-Kisaan Logo"
              className="w-full h-full object-cover scale-[1.32]"
            />
          </div>
          <p className="font-urdu text-xl mt-2 leading-loose">ذخیرۂ کسان</p>
          <p className="font-bold">Zakhira-e-Kisaan</p>
          <p className="text-[11px] text-white/70 mt-1">Thanda Maal, Saaf Hisaab</p>
          <p className="font-urdu text-[11px] text-white/70">ٹھنڈا مال، صاف حساب</p>
        </div>

        <nav className="flex-1 px-3 space-y-1">
          {links.map(({ to, label, urdu, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 transition ${
                  isActive ? "bg-white text-brand-900" : "text-white/90 hover:bg-white/10"
                }`
              }
            >
              <Icon size={18} />
              <div className="flex-1 flex flex-col">
                <span className="text-sm font-medium">{label}</span>
                <span className="font-urdu text-[11px] opacity-70 text-right leading-relaxed">{urdu}</span>
              </div>
            </NavLink>
          ))}
        </nav>

        <div className="m-3 rounded-xl bg-white/10 p-3 flex items-center justify-between">
          <div>
            <p className="text-[11px] text-white/70">Signed in as</p>
            <p className="font-semibold text-sm">{user.username}</p>
            <p className="text-xs text-white/70">{roleLabel[user.role] || user.role}</p>
          </div>
          <button onClick={logout} title="Log out" className="p-2 rounded-lg hover:bg-white/10">
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      <main className="flex-1 p-8 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
