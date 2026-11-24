import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const SETTINGS_MOBILE_ICON_BUTTON_CLASS =
  "max-sm:h-[var(--control-h)] max-sm:w-[var(--control-h)] max-sm:min-w-[var(--control-h)] max-sm:shrink-0 max-sm:px-0";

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

export { SettingsButtonContent, SETTINGS_MOBILE_ICON_BUTTON_CLASS };
