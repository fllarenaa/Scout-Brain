import { brand } from "@scout/design-tokens";

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d={brand.markPath} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
