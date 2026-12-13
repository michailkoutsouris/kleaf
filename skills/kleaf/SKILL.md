---
name: kleaf
description: Work with an unlocked kleaf business file through its local MCP server, "kleaf", as far as the agent grant's switches allow. Use it to read records, add and change them, and look up catalog items and stock.
---

# kleaf

kleaf is a business app that runs offline on the person's computer. Its MCP server, "kleaf", is a local stdio command (kleaf-mcp). The person sets it up in kleaf under Settings → Agents → Set up MCP, which gives the command and the grant's token, KLEAF_GRANT. The server answers only while kleaf is open, its business file is unlocked and the local connector is on.

## What the grant allows

The person who runs kleaf decides what the grant allows, in Settings → Agents: reading records, adding and changing them, seeing prices, and which areas you reach (sales, stock, purchasing, schedule, workshop, stays, business). Call list_operations first. It lists the operations this grant allows, with their arguments. An argument whose name ends in ? may be left out.

## Reading

- search_catalog finds products, services and bundles by name or classification. stock_summary lists quantities by item and location. Neither includes prices.
- read_records runs a reading operation from list_operations: `{ "operation": "customers.listCustomers", "arguments": { … } }`.
- Each call returns at most 50 rows. `truncated` is true when there were more, so narrow the query. Keep quantities with their unit and location.
- Without the grant's See prices switch, money fields are left out of every answer.

## Changing

- change_records runs an operation that adds or changes a record. The change applies at once and shows in kleaf's History under your name, where the person can reverse it. The person also sees a notice of it as it happens.
- To change a record, read it first, then send the whole record back with your changes. Most operations replace the record, so a field you leave out is cleared.
- Nothing can be deleted, and invoices cannot be issued. Without See prices, money fields cannot be sent, and some priced records, such as orders, quotes and stock items, can be added but not edited.
- Make the changes the person asked for. Before several changes at once, say what you will change.

## Limits and refusals

- A grant may make at most 60 calls in any minute. Past that, calls are refused for a moment: wait, then try again.
- A refused call's message names the switch to change. Tell the person what it says.
- "kleaf is locked": ask the person to open the business file in kleaf, unlock it and turn on the local connector in Settings → Agents.
- A revoked or unknown grant: the person creates a new one with Set up MCP and gives you its token.
- Keep the token only in the client's private server configuration.
