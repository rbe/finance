import type { SubsystemRoute } from "@rbe/orgme-contract";
import { navGroups, routes } from "../ui/index.ts";
import type { Language } from "../ui/language.ts";
import { TEXTS } from "./App.texts.ts";

/** The item of the bar that a page without its own item belongs to. */
const PARENT: Record<string, string> = { wertpapier: "depot", kat: "settings" };

interface CurrentPage {
  Page: SubsystemRoute["Page"];
  /** The id of the item of the bar. */
  currentId?: string;
  title: string;
}

/** What the own application shows at a path. An unknown path shows the Dashboard. */
export function currentPage(pathname: string, language: Language): CurrentPage {
  const path = pathname.replace(/^\/+|\/+$/g, "");
  const route = routes.find((candidate) => candidate.path === path) ?? routes[0];
  const group = navGroups[language];
  const item = group.items.find(({ href }) => href === (PARENT[route.path] ?? route.path));
  const texts = TEXTS[language];
  const own: Record<string, string> = { wertpapier: texts.security, kat: texts.category };
  const name = own[route.path] ?? item?.label;
  return { Page: route.Page, currentId: item?.id, title: `${name} · ${group.title}` };
}
