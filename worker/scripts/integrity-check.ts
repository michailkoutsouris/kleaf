// Referential-integrity sweep. The schema deliberately has NO database-level
// foreign keys (FK columns hold publicIds, enforced in app code + import
// remapping), so this script is the compensating control: it scans every
// business publicId reference for dangling targets and reports them.
//
// Read-only. Run: DATABASE_URL=... bun scripts/integrity-check.ts
// Exit code 1 when any dangling reference is found (cron/CI friendly).
import { Pool } from "@neondatabase/serverless";

interface RefCheck {
  /** table.column holding the reference */
  from: string;
  column: string;
  /** referenced table (matched on public_id within the same org) */
  to: string;
  /** only count live referencing rows */
  liveOnly?: boolean;
}

// Every cross-table publicId reference that matters for money/stock/history.
const CHECKS: RefCheck[] = [
  { from: "customer_sales", column: "customer_public_id", to: "customers" },
  { from: "customer_sale_items", column: "customer_sale_id", to: "customer_sales" },
  { from: "customer_sale_items", column: "product_service_public_id", to: "products_services" },
  { from: "customer_sale_item_stock_impacts", column: "customer_sale_id", to: "customer_sales" },
  { from: "customer_sale_item_stock_impacts", column: "inventory_item_id", to: "inventory_items" },
  { from: "inventory_items", column: "primary_supplier_id", to: "inventory_suppliers" },
  { from: "inventory_items", column: "category_id", to: "inventory_categories" },
  { from: "inventory_item_suppliers", column: "inventory_item_id", to: "inventory_items" },
  { from: "inventory_item_suppliers", column: "supplier_id", to: "inventory_suppliers" },
  { from: "inventory_stock_movements", column: "inventory_item_id", to: "inventory_items" },
  { from: "inventory_stock_count_items", column: "inventory_item_id", to: "inventory_items" },
  { from: "inventory_stock_count_items", column: "stock_count_id", to: "inventory_stock_counts" },
  { from: "purchase_orders", column: "supplier_id", to: "inventory_suppliers" },
  { from: "purchase_order_items", column: "purchase_order_id", to: "purchase_orders" },
  { from: "purchase_order_items", column: "inventory_item_id", to: "inventory_items" },
  { from: "purchase_order_receipts", column: "purchase_order_id", to: "purchase_orders" },
  { from: "purchase_order_receipt_items", column: "receipt_id", to: "purchase_order_receipts" },
  { from: "product_service_suppliers", column: "supplier_id", to: "inventory_suppliers" },
  { from: "product_inventory_components", column: "inventory_item_id", to: "inventory_items" },
  { from: "repair_orders", column: "vehicle_public_id", to: "vehicles" },
  { from: "repair_orders", column: "customer_public_id", to: "customers" },
  { from: "repair_order_items", column: "repair_order_id", to: "repair_orders" },
  { from: "service_appointments", column: "vehicle_public_id", to: "vehicles" },
  { from: "service_appointments", column: "customer_public_id", to: "customers" },
  { from: "vehicle_sales_listings", column: "vehicle_public_id", to: "vehicles" },
  { from: "rental_agreements", column: "vehicle_public_id", to: "vehicles" },
  { from: "rental_agreements", column: "customer_public_id", to: "customers" },
  { from: "vehicles", column: "customer_public_id", to: "customers" },
  { from: "booking_documents", column: "booking_id", to: "bookings" },
];

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let problems = 0;

try {
  for (const check of CHECKS) {
    // A reference dangles when the referenced publicId has NO row at all in
    // the same org (soft-deleted targets still exist and are fine —
    // history/restore needs them).
    const { rows } = await pool.query(
      `SELECT f."organization_id" AS org, f."${check.column}" AS ref, count(*)::int AS n
         FROM "${check.from}" f
        WHERE f."${check.column}" IS NOT NULL
          AND f."deleted_at" IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM "${check.to}" t
             WHERE t."organization_id" = f."organization_id"
               AND t."public_id" = f."${check.column}"
          )
        GROUP BY 1, 2
        ORDER BY 3 DESC
        LIMIT 20`,
      [],
    );
    if (rows.length > 0) {
      problems += rows.length;
      console.log(`DANGLING ${check.from}.${check.column} -> ${check.to}:`);
      for (const r of rows) console.log(`  org=${r.org} ref=${r.ref} rows=${r.n}`);
    } else {
      console.log(`ok   ${check.from}.${check.column} -> ${check.to}`);
    }
  }
} finally {
  await pool.end();
}

console.log(problems === 0 ? "\nINTEGRITY OK" : `\n${problems} DANGLING REFERENCE GROUPS`);
process.exit(problems === 0 ? 0 : 1);
