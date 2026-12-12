import { cn } from "@/lib/utils";

interface BrandLogoProps {
  className?: string;
}

const BrandLogo = ({ className }: BrandLogoProps) => {
  return (
    <span className={cn("relative block h-8", className)}>
      <img
        src="/logo-light.svg"
        alt="kleaf"
        className="theme-logo-light h-full w-auto select-none"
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
