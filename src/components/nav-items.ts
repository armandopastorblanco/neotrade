import { Calculator, Eye, LayoutDashboard, NotebookPen, Target } from "lucide-react";

/** The five main pages; label and short are keys of the nav texts. */
export const TABS = [
  { to: "/tableau-de-bord", label: "dashboard", short: "dashboardShort", icon: LayoutDashboard },
  { to: "/opportunites", label: "opportunities", short: "opportunities", icon: Target },
  { to: "/watchlist", label: "watchlist", short: "watchlist", icon: Eye },
  { to: "/journal", label: "journal", short: "journal", icon: NotebookPen },
  { to: "/calculateur", label: "calculator", short: "calculatorShort", icon: Calculator },
] as const;
