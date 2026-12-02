---
name: lm-korvin
description: Look up catalog items and on-hand stock in an unlocked LM Korvin business file through its local MCP server.
---

Use search_catalog for products, services and bundles. Use stock_summary for quantities by item and location. Narrow the query by item name or SKU when a stock response is truncated. Each call returns at most 50 rows. Keep quantities with their unit and location. Prices and account balances are outside the grant.

For a locked connection, ask the operator to open the intended business file, unlock it and enable the local connector in Settings → Agent access. For a revoked grant, use Set up MCP to create a replacement. Keep the token in the client's private server configuration.
