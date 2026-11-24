import type {
  ComponentPropsWithoutRef,
  ReactNode,
} from "react";

import {
  Tabs,
  TabsContent,
  TabsList,
} from "@/components/ui/tabs";
import { DialogScrollBody } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type TabbedFormBodyMode = "scroll-area" | "tab-content-scroll";

interface TabbedFormShellProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  tabsClassName?: string;
  listClassName?: string;
  listAriaLabel?: string;
  bodyMode?: TabbedFormBodyMode;
  bodyClassName?: string;
  triggers: ReactNode;
  children: ReactNode;
  afterBody?: ReactNode;
}

interface TabbedFormContentProps
  extends ComponentPropsWithoutRef<typeof TabsContent> {
  scrollable?: boolean;
  bodyClassName?: string;
}

const TabbedFormShell = ({
  value,
  defaultValue,
  onValueChange,
  tabsClassName,
  listClassName,
  listAriaLabel,
  bodyMode = "tab-content-scroll",
  bodyClassName,
  triggers,
  children,
  afterBody,
}: TabbedFormShellProps) => {
  const usesSharedScrollArea = bodyMode === "scroll-area";
  const resolvedBodyClassName =
    usesSharedScrollArea
      ? cn("flex-1 min-h-0", bodyClassName)
      : bodyClassName;

  return (
    <Tabs
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
      className={cn("w-full flex flex-col", tabsClassName)}
    >
      <TabsList
        aria-label={listAriaLabel}
        className={cn("flex-shrink-0", listClassName)}
      >
        {triggers}
      </TabsList>

      {usesSharedScrollArea ? (
        <DialogScrollBody className={resolvedBodyClassName}>
          {children}
        </DialogScrollBody>
      ) : resolvedBodyClassName ? (
        <div className={resolvedBodyClassName}>{children}</div>
      ) : (
        children
      )}

      {afterBody}
    </Tabs>
  );
};

const TabbedFormContent = ({
  className,
  children,
  scrollable = false,
  bodyClassName,
  ...props
}: TabbedFormContentProps) => {
  const content = scrollable ? (
    <DialogScrollBody className={cn("flex-1 min-h-0", bodyClassName)}>
      {children}
    </DialogScrollBody>
  ) : bodyClassName ? (
    <div className={bodyClassName}>{children}</div>
  ) : (
    children
  );

  return (
    <TabsContent
      className={cn(scrollable && "flex min-h-0 flex-1 flex-col", className)}
      {...props}
    >
      {content}
    </TabsContent>
  );
};

export {
  TabbedFormShell,
  TabbedFormContent,
};
