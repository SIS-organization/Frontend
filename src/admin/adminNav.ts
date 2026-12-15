import type { ComponentType, SVGProps } from "react";
import {
  BuildingIcon,
  CalendarRangeIcon,
  ChartIcon,
  CircleHelpIcon,
  ClipboardListIcon,
  CreditCardIcon,
  MessageWarningIcon,
  UsersIcon,
} from "./AdminIcons";

export type AdminSection = {
  /** Calea relativă la /admin (ex. „orar” → /admin/orar). */
  path: string;
  /** Textul din meniu și din „Consolă operațională / …”. */
  label: string;
  /** Textul din „Consolă operațională / …”, dacă e mai scurt decât cel din meniu (ex. „Ajutor”). */
  crumb?: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  /**
   * true = secțiunea are pagină și poate fi deschisă.
   * false = apare în meniu (ca în Figma), dar e inactivă până o implementăm.
   */
  ready: boolean;
};

// Meniul din stânga, în ordinea din Figma („Administrare · Baza sportivă”).
// Toate secțiunile sunt implementate; „Cont și preferințe” din Figma a fost scoasă din administrare.
export const adminSections: AdminSection[] = [
  { path: "orar", label: "Orar și incidente", Icon: CalendarRangeIcon, ready: true },
  // Nu e în Figma: administrarea facilităților (KAN-82), adăugată după orar.
  { path: "facilitati", label: "Facilități", Icon: BuildingIcon, ready: true },
  // Nu e în Figma: sesizările utilizatorilor despre facilități (KAN-109).
  { path: "sesizari", label: "Sesizări", Icon: MessageWarningIcon, ready: true },
  { path: "rezervari", label: "Rezervări", Icon: ClipboardListIcon, ready: true },
  // Nu e în Figma: toate plățile, cu totalurile și exportul (GET /admin/payments).
  { path: "plati", label: "Plăți", Icon: CreditCardIcon, ready: true },
  { path: "utilizatori", label: "Utilizatori", Icon: UsersIcon, ready: true },
  { path: "rapoarte", label: "Rapoarte", Icon: ChartIcon, ready: true },
  { path: "jurnal", label: "Jurnal și notificări", Icon: ClipboardListIcon, ready: true },
];

// Legătura din partea de jos a meniului: „Ajutor și regulament” (/admin/ajutor).
export const adminHelpSection: AdminSection = {
  path: "ajutor",
  label: "Ajutor și regulament",
  crumb: "Ajutor",
  Icon: CircleHelpIcon,
  ready: true,
};

export const allAdminSections = [...adminSections, adminHelpSection];

/** Mesajul afișat (tooltip) pe elementele de meniu încă neimplementate. */
export const COMING_SOON = "Disponibil în curând";
