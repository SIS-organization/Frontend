import { BellIcon, CalendarIcon, CreditCardIcon, GridIcon, MegaphoneIcon } from "../common/AppIcons";

export const navItems = [
  { to: "/", label: "Facilități", Icon: GridIcon },
  { to: "/programari", label: "Programările mele", Icon: CalendarIcon },
  { to: "/plati", label: "Plățile mele", Icon: CreditCardIcon },
  { to: "/sesizari", label: "Sesizări", Icon: MegaphoneIcon },
  { to: "/notificari", label: "Notificări", Icon: BellIcon },
];

// Titlul paginii curente, afișat în bara de sus („Campus Suceava / …”).
export function pageTitle(pathname: string): string {
  if (pathname.startsWith("/programari")) return "Programările mele";
  if (pathname.startsWith("/notificari")) return "Notificări";
  if (pathname.startsWith("/plati")) return "Plățile mele";
  if (pathname.startsWith("/sesizari")) return "Sesizări";
  if (pathname.startsWith("/profil")) return "Profilul meu";
  if (pathname.startsWith("/ajutor")) return "Ajutor și regulament";
  if (pathname.startsWith("/anulare-rapida")) return "Eliberează locul";
  return "Facilități";
}
