import type { ReactNode } from "react";

interface PageTransitionProps {
  children: ReactNode;
}

const PageTransition = ({ children }: PageTransitionProps) => {
  return <div className="kleaf-page-in">{children}</div>;
};

export default PageTransition;
