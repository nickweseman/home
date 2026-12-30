import { Cpu, MapPin, Plug, Wifi } from "lucide-react";
import type { AssetCategory } from "../../shared/types";

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="14" fill="var(--chrome-surface)" stroke="var(--chrome-border)" strokeWidth="2" />
      <path
        d="M12 31L32 14L52 31"
        fill="none"
        stroke="var(--chrome-accent)"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 28.5V48a3 3 0 0 0 3 3h22a3 3 0 0 0 3-3V28.5"
        fill="none"
        stroke="var(--chrome-text)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="27" y="36" width="10" height="15" rx="2" fill="var(--chrome-accent)" />
    </svg>
  );
}

export function CategoryIcon({ category, size = 18 }: { category: AssetCategory; size?: number }) {
  switch (category) {
    case "system":
      return <Cpu size={size} aria-hidden="true" />;
    case "appliance":
      return <Plug size={size} aria-hidden="true" />;
    case "smart":
      return <Wifi size={size} aria-hidden="true" />;
    case "location":
      return <MapPin size={size} aria-hidden="true" />;
  }
}

export function CategoryTile({
  category,
  size = "md",
}: {
  category: AssetCategory;
  size?: "sm" | "md" | "lg";
}) {
  const iconSize = size === "lg" ? 24 : size === "sm" ? 16 : 19;
  const sizeClass = size === "lg" ? "icon-tile-lg" : size === "sm" ? "icon-tile-sm" : "";
  return (
    <span className={`icon-tile ${sizeClass} tile-${category}`} aria-hidden="true">
      <CategoryIcon category={category} size={iconSize} />
    </span>
  );
}
