import {
  Calculator,
  ClipboardList,
  Eye,
  LayoutDashboard,
  NotebookPen,
  Target,
  Wallet,
} from "lucide-react";

/** The main pages; label is a key of the nav texts. */
export const TABS = [
  { to: "/tableau-de-bord", label: "dashboard", icon: LayoutDashboard },
  { to: "/portefeuille", label: "portfolio", icon: Wallet },
  { to: "/opportunites", label: "opportunities", icon: Target },
  { to: "/ordres", label: "orders", icon: ClipboardList },
  { to: "/watchlist", label: "watchlist", icon: Eye },
  { to: "/journal", label: "journal", icon: NotebookPen },
  { to: "/calculateur", label: "calculator", icon: Calculator },
] as const;
