import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface SummaryStackProps {
  children: ReactNode;
  className?: string;
}

interface SummaryStackRowProps {
  label: ReactNode;
  value: ReactNode;
  className?: string;
  labelClassName?: string;
  valueClassName?: string;
}

const SummaryStack = ({ children, className }: SummaryStackProps) => {
  return <div className={cn("space-y-2", className)}>{children}</div>;
};

const SummaryStackRow = ({
  label,
  value,
  className,
  labelClassName,
  valueClassName,
}: SummaryStackRowProps) => {
  return (
    <div className={cn("flex justify-between text-sm", className)}>
      <span className={labelClassName}>{label}</span>
      <span className={valueClassName}>{value}</span>
    </div>
  );
};

export { SummaryStack, SummaryStackRow };
