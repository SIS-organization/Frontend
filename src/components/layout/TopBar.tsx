import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ChevronDownIcon, HelpCircleIcon, LogOutIcon, UserIcon } from "../common/AppIcons";
import LogoutConfirmDialog from "../common/LogoutConfirmDialog";
import { useAuth } from "../../context/useAuth";
import { useNow } from "../../hooks/useNow";
import { longDate } from "../../utils/dates";
import { initials } from "../../utils/initials";
import { navItems, pageTitle } from "./navItems";

// Bara de sus din design: „Campus Suceava / pagina”, data de azi, comunitatea și meniul contului.
export default function TopBar() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const today = useNow(60_000);
  const community = user?.role === "guest" ? "Public extern" : "Comunitatea USV";

  const closeMenu = () => setMenuOpen(false);

  const handleLogout = () => {
    setConfirmLogout(false);
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <header className="sticky top-0 z-20 border-b border-black/10 bg-white">
      <div className="flex h-20 items-center justify-between gap-4 px-5 md:px-10">
        <p className="text-[13px] text-muted">
          <span className="hidden sm:inline">Campus Suceava</span>
          <span className="mx-2.5 hidden sm:inline">/</span>
          <span className="font-semibold text-heading">{pageTitle(pathname)}</span>
        </p>
        <div className="relative flex items-center gap-4">
          <span className="hidden text-[13px] text-muted md:inline">{longDate(today)}</span>
          <span className="rounded-md bg-[#e3f0ee] px-2.5 py-1.5 text-[11px] font-semibold text-primary">
            {community}
          </span>
          {/* Avatarul cu inițiale + săgeata: semnul obișnuit pentru „contul meu”, pe telefon și pe calculator. */}
          <button
            type="button"
            aria-label="Meniul contului"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="flex items-center gap-1 rounded-full p-0.5 pr-1.5 text-muted hover:bg-bg"
          >
            <span className="grid size-8 place-items-center rounded-full bg-primary text-[11px] font-semibold text-white">
              {initials(user?.name ?? "")}
            </span>
            <ChevronDownIcon className={`size-4 transition-transform ${menuOpen ? "rotate-180" : ""}`} />
          </button>
          {menuOpen && (
            <>
              {/* Un clic oriunde în afara meniului îl închide. */}
              <button
                type="button"
                aria-hidden="true"
                tabIndex={-1}
                onClick={closeMenu}
                className="fixed inset-0 z-10 cursor-default"
              />
              <div
                role="menu"
                className="absolute right-0 top-11 z-20 w-64 rounded-xl border border-black/10 bg-white p-1.5 shadow-lg"
              >
                <Link
                  to="/profil"
                  role="menuitem"
                  onClick={closeMenu}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-bg"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-[13px] font-semibold text-white">
                    {initials(user?.name ?? "")}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-heading">{user?.name}</span>
                    <span className="block text-xs text-primary">Vezi profilul</span>
                  </span>
                </Link>
                <div className="my-1.5 border-t border-black/10" />
                <MenuLink to="/profil" onClick={closeMenu} icon={<UserIcon className="size-4" />}>
                  Profilul meu
                </MenuLink>
                <MenuLink to="/ajutor" onClick={closeMenu} icon={<HelpCircleIcon className="size-4" />}>
                  Ajutor și regulament
                </MenuLink>
                <div className="my-1.5 border-t border-black/10" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    setConfirmLogout(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-red-700 hover:bg-red-50"
                >
                  <LogOutIcon className="size-4" />
                  Deconectare
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {/* Pe ecrane mici meniul lateral e ascuns, deci navigarea apare aici. */}
      <nav className="flex gap-2 overflow-x-auto px-5 pb-3 lg:hidden">
        {navItems.map(({ to, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${isActive ? "bg-lime text-heading" : "text-muted"}`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <LogoutConfirmDialog
        open={confirmLogout}
        name={user?.name}
        onCancel={() => setConfirmLogout(false)}
        onConfirm={handleLogout}
      />
    </header>
  );
}

function MenuLink({
  to,
  onClick,
  icon,
  children,
}: {
  to: string;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      role="menuitem"
      onClick={onClick}
      className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-heading hover:bg-bg"
    >
      <span className="text-muted">{icon}</span>
      {children}
    </Link>
  );
}
