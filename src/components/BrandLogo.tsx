import { useState } from "react";

import { cn } from "@/lib/utils";

interface BrandLogoProps {
  compact?: boolean;
  className?: string;
}

const BrandLogo = ({ compact = false, className }: BrandLogoProps) => {
  const [logoError, setLogoError] = useState(false);

  if (logoError) {
    return (
      <span
        className={cn(
          "font-heading text-sm font-semibold tracking-[0.08em]",
          className,
        )}
      >
        LM Korvin
      </span>
    );
  }

  if (compact) {
    return (
      <img
        src="/favicon.svg"
        alt="LM Korvin"
        className={cn("h-8 w-8 select-none", className)}
        onError={() => setLogoError(true)}
        draggable="false"
      />
    );
  }

  return (
    <span className={cn("relative block h-8", className)}>
      <img
        src="/logo-light.svg"
        alt="LM Korvin"
        className="theme-logo-light h-full w-auto select-none"
        onError={() => setLogoError(true)}
        draggable="false"
      />
      <img
        src="/logo-dark.svg"
        alt=""
        className="theme-logo-dark absolute inset-0 h-full w-auto select-none"
        draggable="false"
        aria-hidden="true"
      />
    </span>
  );
};

export default BrandLogo;
