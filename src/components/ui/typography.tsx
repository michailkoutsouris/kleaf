import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const textVariants = cva("font-body text-foreground", {
  variants: {
    variant: {
      sectionTitle: "font-heading text-title font-medium tracking-heading text-heading",
      body: "text-sm text-foreground",
      muted: "text-sm text-muted-foreground",
    },
  },
  defaultVariants: {
    variant: "body",
  },
});

type TextProps = React.HTMLAttributes<HTMLElement> &
  VariantProps<typeof textVariants> & {
    as?: React.ElementType;
  };

const Text = ({ as: Comp = "p", className, variant, ...props }: TextProps) => (
  <Comp className={cn(textVariants({ variant }), className)} {...props} />
);

export { Text };
