---
name: kleaf
description: Work with an unlocked kleaf business file through its local MCP server, as far as the grant's switches allow: read records, add and change them, look up catalog items and stock.
---

The person who runs kleaf decides what this grant allows in Settings → Agents: reading, adding and changing records, seeing prices, and which areas (sales, stock, purchasing, schedule, workshop, stays, business). Call list_operations first: it lists the operations this grant allows, with their arguments. A name ending in ? may be left out.

Use read_records with an operation's name to read. Use change_records to add or change a record. A change applies at once and shows in History under your name, where the person can reverse it. To change a record, read it first and send the whole record back with the changes made: most operations replace the record, so a field left out is cleared. Nothing can be deleted, and invoices cannot be issued.

Use search_catalog for products, services and bundles, and stock_summary for quantities by item and location. Each call returns at most 50 rows: narrow the query when a response is truncated. Keep quantities with their unit and location. Without the grant's See prices switch, money fields are left out and cannot be sent, and some priced records can be added but not edited.

When a call is refused, tell the person what the message says: it names the switch to change. For a locked connection, ask them to open the intended business file, unlock it and turn on the local connector in Settings → Agents. For a revoked grant, they use Set up MCP to create a replacement. Keep the token in the client's private server configuration.
