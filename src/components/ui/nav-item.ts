/* THE navigation row: a sidebar link, the Settings link, a settings section
   (a vertical tab). Rest is muted text; under the pointer the hover wash and
   the text colour; the current one (`aria-current="page"`, or an active tab)
   the selected wash, the heading colour and medium weight. Flat: no edge, no
   shadow. A plain class string: a NavLink takes it, and a vertical TabsTrigger
   (ui/tabs.tsx) is built from it. */
export const NAV_ITEM_CLASS =
  "flex h-[var(--sidebar-row-h)] min-w-0 items-center justify-start gap-2.5 rounded-md border-0 px-2 text-left text-control font-normal text-muted-foreground transition-colors duration-fast ease-kleaf hover:bg-fill-hover hover:text-foreground aria-[current=page]:bg-fill-selected aria-[current=page]:font-medium aria-[current=page]:text-heading aria-[current=page]:hover:bg-fill-selected data-[state=active]:bg-fill-selected data-[state=active]:font-medium data-[state=active]:text-heading data-[state=active]:hover:bg-fill-selected";
