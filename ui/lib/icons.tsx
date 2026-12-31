// The icons that a category can have, by the stored name.
import {
  Home,
  ShoppingCart,
  Car,
  Drama,
  Pill,
  Wallet,
  Tv,
  Package,
  Plane,
  Utensils,
  ShoppingBag,
  Smartphone,
  GraduationCap,
  Dumbbell,
  PawPrint,
  Laptop,
  Music,
  Hospital,
  Zap,
  Gift,
  Globe,
  Coffee,
  Fish,
  Wrench,
  Gamepad2,
  Dog,
  Droplets,
  Target,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type { LucideIcon };

/** Map from stored icon-name string → Lucide component. */
export const ICON_MAP: Record<string, LucideIcon> = {
  Home,
  ShoppingCart,
  Car,
  Drama,
  Pill,
  Wallet,
  Tv,
  Package,
  Plane,
  Utensils,
  ShoppingBag,
  Smartphone,
  GraduationCap,
  Dumbbell,
  PawPrint,
  Laptop,
  Music,
  Hospital,
  Zap,
  Gift,
  Globe,
  Coffee,
  Fish,
  Wrench,
  Gamepad2,
  Dog,
  Droplets,
  Target,
};

/**
 * Render a Lucide icon by name string.
 * Falls back to `Package` if the name is unknown (e.g. old emoji data).
 */
export function DynIcon({
  name,
  size = 16,
  color,
}: {
  name: string;
  size?: number;
  color?: string;
}) {
  const Icon: LucideIcon = ICON_MAP[name] ?? Package;
  return <Icon size={size} color={color} strokeWidth={1.75} aria-hidden="true" />;
}
