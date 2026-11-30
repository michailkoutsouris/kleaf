import type { ReactNode } from "react";

interface PageTransitionProps {
  children: ReactNode;
}

const PageTransition = ({ children }: PageTransitionProps) => {
  return <div className="korvin-page-in">{children}</div>;
};

export default PageTransition;
