import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const textVariants = cva("font-body text-foreground", {
  variants: {
    variant: {
      kicker: "kleaf-kicker",
      sectionTitle: "font-heading text-[0.9375rem] font-medium tracking-heading text-heading",
      cardTitle: "font-heading text-[0.9375rem] font-medium tracking-heading text-heading",
      body: "text-sm text-foreground",
      muted: "text-sm text-muted-foreground",
      caption: "text-xs text-muted-foreground",
      metric: "text-2xl font-medium tracking-display text-heading",
    },
    mono: {
      true: "font-mono tabular-nums",
      false: "",
    },
  },
  defaultVariants: {
    variant: "body",
    mono: false,
  },
});

type TextProps = React.HTMLAttributes<HTMLElement> &
  VariantProps<typeof textVariants> & {
    as?: React.ElementType;
  };

const Text = ({ as: Comp = "p", className, variant, mono, ...props }: TextProps) => (
  <Comp className={cn(textVariants({ variant, mono }), className)} {...props} />
);

export { Text };
