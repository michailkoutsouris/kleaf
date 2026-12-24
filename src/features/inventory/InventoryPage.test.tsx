// The Inventory page's low-stock figures follow the service's rule: the
// lowStock flag it sends on each item, never a client re-count.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toast } from "@/lib/toast";
import { renderPage as renderInShell } from "@/test/render";
import { serveRpc } from "@/test/service";
import InventoryPage from "./InventoryPage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const item = (id: string, name: string, currentStock: number, minimumStock: number, lowStock: boolean) => ({
  id,
  sku: id,
  name,
  unit: "pcs",
  costPrice: 1,
  sellingPrice: 2,
  currentStock,
  minimumStock,
  reorderQuantity: 0,
  status: "active",
  trackStock: true,
  allowNegativeStock: false,
  lowStock,
  createdAt: 0,
  version: 1,
});

// The service marks Bolt and Washer low; Hinge sits under its minimum too, but the service does not count it.
const ITEMS = [
  item("ITM-WASHER01", "Washer", 3, 5, true),
  item("ITM-BOLT0001", "Bolt", 1, 4, true),
  item("ITM-HINGE001", "Hinge", 2, 10, false),
  item("ITM-NAIL0001", "Nail", 50, 10, false),
];

const serve = () => serveRpc({ "inventory.listInventoryItems": ITEMS as never, "settings.getSettings": { currency: "EUR" } });

const renderPage = (tab = "") => renderInShell(<InventoryPage />, { initialEntries: [`/operations/inventory${tab}`] });

describe("the Inventory page's low stock", () => {
  it("counts and lists the items the service marks low, the emptiest first, and offers to replenish them", async () => {
    serve();
    renderPage();

    const tile = await screen.findByRole("button", { name: "Low stock" });
    await waitFor(() => expect(tile).toHaveAccessibleDescription(/^2\b/));
    expect(tile).toHaveAccessibleDescription(/Bolt.*1 \(min 4\).*Washer.*3 \(min 5\)/);
    expect(tile).not.toHaveAccessibleDescription(/Hinge/);
    expect(within(screen.getByRole("banner", { name: "Page head" })).getByRole("button", { name: "Replenish 2" })).toBeInTheDocument();
  });

  it("opens the items filtered to those the service marks low", async () => {
    const user = userEvent.setup();
    serve();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Low stock" }));

    await waitFor(() => expect(screen.queryByRole("row", { name: /Nail/ })).not.toBeInTheDocument());
    expect(screen.getByRole("row", { name: /Bolt/ })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Washer/ })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /Hinge/ })).not.toBeInTheDocument();
  });
});

describe("counting by scan", () => {
  /** The events' own clock, so that the keys come as fast as a test says, however slow the computer is. */
  let clock = 0;
  let msPerKey = 0;
  const tick = () => {
    clock += msPerKey;
  };
  beforeEach(() => {
    vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => clock);
    window.addEventListener("keydown", tick, true);
  });
  afterEach(() => window.removeEventListener("keydown", tick, true));

  /** The count of Nail (50 recorded), opened by its scan. */
  const openCount = async () => {
    const codes: Record<string, string> = { "ITM-WASHER01": "50123451", "ITM-BOLT0001": "HNG007", "ITM-HINGE001": "2001", "ITM-NAIL0001": "5201234567890" };
    const service = serveRpc({
      "inventory.listInventoryItems": ITEMS.map((one) => ({ ...one, barcode: codes[one.id] })) as never,
      "inventory.reconcileStockCount": { stockCount: { id: "CNT-1" }, inventoryItems: [{ currentStock: 12 }] } as never,
      "settings.getSettings": { currency: "EUR" },
    });
    renderPage("?tab=counts-due");
    const user = userEvent.setup();
    /** Presses `keys` after a pause, each `ms` after the one before. */
    const press = async (keys: string, ms: number) => {
      clock += 1000;
      msPerKey = ms;
      await user.keyboard(keys);
    };
    // Nothing is due, and the scan still finds its item.
    expect(await screen.findByText("No counts due")).toBeInTheDocument();
    const scanField = screen.getByRole("textbox", { name: "Scan or type a barcode" });
    await user.click(scanField);
    await press("5201234567890{Enter}", 8);
    const dialog = await screen.findByRole("dialog", { name: "Stock count" });
    expect(dialog).toHaveTextContent("Nail");
    const counted = within(dialog).getByRole("spinbutton", { name: /Counted quantity/ });
    await waitFor(() => expect(counted).toHaveFocus());
    const saved = () => service.sent("inventory.reconcileStockCount").map(({ items }) => items?.map((one) => [one.itemId, one.countedQuantity]));
    return { user, press, counted, scanField, saved };
  };

  it("opens the count of the item scanned, due or not, takes the number typed and is ready for the next scan", async () => {
    const { user, press, counted, scanField, saved } = await openCount();
    await user.clear(counted);
    await press("12{Enter}", 60);
    await waitFor(() => expect(saved()).toEqual([[["ITM-NAIL0001", 12]]]));
    await waitFor(() => expect(scanField).toHaveFocus());
  });

  // Regression: the scan's digits were added to the number typed before it, and its Enter saved them.
  it.each([
    ["after a typed number", "12", "50123451", 8],
    ["after a number with decimals", "2.5", "5201234567890", 8],
    ["of a code with letters, which the field drops", "12", "HNG007", 8],
    ["of a short code", "12", "2001", 8],
    ["of a one-digit code that no item has", "12", "7", 8],
    ["by a slow scanner", "12", "50123451", 45],
    ["by a slow scanner, with letters", "12", "HNG007", 45],
  ])("never counts a scan %s", async (_, typed, code, ms) => {
    const { user, press, counted, saved } = await openCount();
    await user.clear(counted);
    await press(typed, 60);
    await press(`${code}{Enter}`, ms);
    expect(screen.getByRole("dialog", { name: "Stock count" })).toHaveTextContent(/A barcode is not a quantity/);
    expect(counted).toHaveValue(Number(typed));
    expect(saved()).toEqual([]);

    // The number typed is still there to save.
    await press("{Enter}", 60);
    await waitFor(() => expect(saved()).toEqual([[["ITM-NAIL0001", Number(typed)]]]));
  });

  it("does not count another scan of the item being counted, and lets the number be typed over the recorded one", async () => {
    const { press, counted, saved } = await openCount();
    await press("5201234567890{Enter}", 8);
    await press("5201234567890{Enter}", 8);
    expect(counted).toHaveValue(50);
    expect(saved()).toEqual([]);
    await press("4", 60);
    expect(counted).toHaveValue(4);
    expect(screen.queryByText(/A barcode is not a quantity/)).not.toBeInTheDocument();
    await press("{Enter}", 60);
    await waitFor(() => expect(saved()).toEqual([[["ITM-NAIL0001", 4]]]));
  });

  it("takes what is typed right after a scan: its Enter ended it", async () => {
    const { press, counted, saved } = await openCount();
    await press("5201234567890{Enter}4", 8);
    expect(counted).toHaveValue(4);
    await press("{Enter}", 60);
    await waitFor(() => expect(saved()).toEqual([[["ITM-NAIL0001", 4]]]));
  });

  // 2001 is Hinge's barcode as well. Fingers that roll have the next key down before the last one is up.
  it.each([
    ["typed fast", "2001{Enter}", 45, 2001],
    ["rolled over the keys", "{1>}{2>}{/1}{3>}{/2}{Enter}{/3}", 20, 123],
    ["whose only digit is rolled into Enter", "{4>}{Enter}{/4}", 10, 4],
  ])("takes a number %s", async (_, keys, ms, count) => {
    const { user, press, counted, saved } = await openCount();
    await user.clear(counted);
    await press(keys, ms);
    await waitFor(() => expect(saved()).toEqual([[["ITM-NAIL0001", count]]]));
  });

  it("takes a number whose key was held down, which repeats as fast as a scanner types", async () => {
    const { user, press, counted, saved } = await openCount();
    await user.clear(counted);
    await press("{7>}", 15);
    for (let repeats = 0; repeats < 20; repeats += 1) fireEvent.keyDown(counted, { key: "7", code: "Digit7", repeat: true });
    await user.keyboard("{/7}{Enter}");
    await waitFor(() => expect(saved()).toEqual([[["ITM-NAIL0001", 7]]]));
  });

  it("refuses a count that no stock can have", async () => {
    const { user, press, counted, saved } = await openCount();
    await user.clear(counted);
    await press("100000000{Enter}", 60);
    expect(counted).toHaveAccessibleDescription("Quantity is too large");
    expect(saved()).toEqual([]);
  });

  it("says at the scan that a tracked item is not counted, and offers its adjustment", async () => {
    const service = serveRpc({
      "inventory.listInventoryItems": [{ ...ITEMS[0], barcode: "50123451", trackingMode: "lot" }] as never,
      "settings.getSettings": { currency: "EUR" },
    });
    renderPage("?tab=counts-due");
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Scan or type a barcode" }), "50123451{Enter}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't count the item", description: expect.stringMatching(/^"Washer" is serial\/lot-tracked/) }));
    act(() => vi.mocked(toast).mock.lastCall![0].actions!.find((action) => action.label === "Adjust stock")!.onClick!());
    expect(await screen.findByRole("dialog", { name: "Adjust stock" })).toHaveTextContent("Washer");
    expect(service.sent("inventory.reconcileStockCount")).toEqual([]);
  });

  it("greys Count stock in a tracked item's menu, with the reason", async () => {
    serveRpc({ "inventory.listInventoryItems": [{ ...ITEMS[0], trackingMode: "serial" }] as never, "settings.getSettings": { currency: "EUR" } });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "More actions" }));
    const entry = await screen.findByRole("menuitem", { name: "Count stock" });
    expect(entry).toHaveAttribute("aria-disabled", "true");
    expect(entry).toHaveAttribute("aria-description", expect.stringMatching(/^"Washer" is serial\/lot-tracked/));
  });
});
