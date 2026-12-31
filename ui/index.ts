// The UI package of Finanzen (rule 9 of the contract of rbe/orgme-contract).
// OrgMe imports "@rbe/finance/ui". The consumer provides react, react-dom,
// @rbe/orgme-contract, and @rbe/orgme-ui with its "styles.css".
import type {
  SubsystemLanguage,
  SubsystemNavGroup,
  SubsystemRoute,
  SubsystemUiPackage,
} from "@rbe/orgme-contract";
import { lazy } from "react";
import { financePage } from "./financePage.tsx";
import "@rbe/orgme-ui/tokens.css";
import "./styles.css";

// The bar needs no view, so each view, and with it the chart library, loads
// when its page opens for the first time.
const Abos = lazy(async () => ({ default: (await import("./views/Abos.tsx")).Abos }));
const Dashboard = lazy(async () => ({
  default: (await import("./views/Dashboard.tsx")).Dashboard,
}));
const Depot = lazy(async () => ({
  default: (await import("./views/Depot.tsx")).Depot,
}));
const DepotDetail = lazy(async () => ({
  default: (await import("./views/DepotDetail.tsx")).DepotDetail,
}));
const Einstellungen = lazy(async () => ({
  default: (await import("./views/Einstellungen.tsx")).Einstellungen,
}));
const Haushaltsbuch = lazy(async () => ({
  default: (await import("./views/Haushaltsbuch.tsx")).Haushaltsbuch,
}));
const Import = lazy(async () => ({
  default: (await import("./views/Import.tsx")).Import,
}));
const Jahresansicht = lazy(async () => ({
  default: (await import("./views/Jahresansicht.tsx")).Jahresansicht,
}));
const KategorieDetail = lazy(async () => ({
  default: (await import("./views/KategorieDetail.tsx")).KategorieDetail,
}));

/** The pages. The shell matches a path exactly, so a page takes its subject from the query. */
export const routes: SubsystemRoute[] = [
  { path: "", Page: financePage(Dashboard) },
  { path: "jahr", Page: financePage(Jahresansicht) },
  { path: "buch", Page: financePage(Haushaltsbuch) },
  { path: "abos", Page: financePage(Abos) },
  { path: "depot", Page: financePage(Depot) },
  { path: "wertpapier", Page: financePage(DepotDetail) },
  { path: "import", Page: financePage(Import) },
  { path: "settings", Page: financePage(Einstellungen) },
  { path: "kat", Page: financePage(KategorieDetail) },
];

/** The group of the subsystem in the sidebar. Each href is relative to the mount place. */
export const navGroup: SubsystemNavGroup = {
  id: "finance",
  title: "Finanzen",
  items: [
    { id: "finance-dashboard", label: "Dashboard", href: "" },
    { id: "finance-jahr", label: "Jahresansicht", href: "jahr" },
    { id: "finance-buch", label: "Haushaltsbuch", href: "buch" },
    { id: "finance-abos", label: "Abos", href: "abos" },
    { id: "finance-depot", label: "Depot", href: "depot" },
    { id: "finance-import", label: "Import", href: "import" },
    { id: "finance-settings", label: "Einstellungen", href: "settings" },
  ],
};

const ENGLISH_LABELS: Record<string, string> = {
  "finance-dashboard": "Dashboard",
  "finance-jahr": "Year",
  "finance-buch": "Household book",
  "finance-abos": "Subscriptions",
  "finance-depot": "Securities",
  "finance-import": "Import",
  "finance-settings": "Settings",
};

/** The group in each language, with the same ids and hrefs. */
export const navGroups: Record<SubsystemLanguage, SubsystemNavGroup> = {
  de: navGroup,
  en: {
    ...navGroup,
    title: "Finance",
    items: navGroup.items.map((item) => ({ ...item, label: ENGLISH_LABELS[item.id] })),
  },
};

/** The whole package, for a shell that takes the exports as one value. */
export const financeUi: SubsystemUiPackage = { navGroup, navGroups, routes };
