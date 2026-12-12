import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { SupplierLinksEditor, linksToSave, supplierLinkRows, type SupplierLinkRow } from "./SupplierLinkCard";
import type { InventorySupplier } from "./suppliers-storage";

const suppliers = [{ id: "SUP-1", name: "Acme" }, { id: "SUP-2", name: "Beta" }] as InventorySupplier[];

let latest: SupplierLinkRow[] = [];
function Editor({ initial }: { initial: SupplierLinkRow[] }) {
  const [links, setLinks] = useState(initial);
  latest = links;
  return <SupplierLinksEditor links={links} onChange={setLinks} suppliers={suppliers} />;
}

describe("SupplierLinksEditor", () => {
  it("keeps one preferred supplier and hands the preference on when the preferred one is removed", async () => {
    const user = userEvent.setup();
    render(<Editor initial={supplierLinkRows([{ supplierId: "SUP-1", isPrimary: true }, { supplierId: "SUP-2", leadTimeDays: 3 }])} />);

    await user.click(screen.getAllByRole("switch", { name: "Preferred Supplier" })[1]);
    expect(latest.map((link) => link.isPrimary)).toEqual([false, true]);

    await user.click(screen.getAllByRole("button", { name: "Remove supplier" })[1]);
    expect(linksToSave(latest)).toEqual([expect.objectContaining({ supplierId: "SUP-1", isPrimary: true })]);
  });

  it("adds a link to pick a supplier for, which the save leaves out until one is picked", async () => {
    const user = userEvent.setup();
    render(<Editor initial={[]} />);
    await user.click(screen.getByRole("button", { name: "Add Supplier" }));
    expect(latest).toEqual([expect.objectContaining({ supplierId: "", isPrimary: true })]);
    expect(linksToSave(latest)).toEqual([]);
  });
});
