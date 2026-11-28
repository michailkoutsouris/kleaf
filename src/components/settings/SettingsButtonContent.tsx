import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface SettingsButtonContentProps {
  icon: ReactNode;
  label: ReactNode;
  labelClassName?: string;
  showLabelOnMobile?: boolean;
}

const SettingsButtonContent = ({
  icon,
  label,
  labelClassName,
  showLabelOnMobile = false,
}: SettingsButtonContentProps) => {
  return (
    <>
      {icon}
      <span
        className={cn(
          showLabelOnMobile ? "inline" : "hidden sm:inline",
          labelClassName,
        )}
      >
        {label}
      </span>
    </>
  );
};

export { SettingsButtonContent };
