# Northstar Business OS — Interactive MVP Demo

This is a front-end-only, fictional supermarket demonstration for the AI-BOS product direction.

## Run locally
Open `index.html` in a modern browser. No package installation, backend, database server, API key or external API is required.

## Demo company
- Company: Northstar Mart
- Branch: Patna Central
- Owner: Aarav Mehta
- Business: Supermarket & grocery
- All company, customer, supplier, invoice and financial data is fictional sample data.

## Modules demonstrated
1. Overview dashboard and operational alerts
2. POS billing with cart, customer selection and payment method
3. Inventory catalogue, stock levels and adding a product
4. Supplier purchases and receiving stock
5. Customer profiles and purchase relationship metrics
6. Sales, gross profit estimate and payment mix reports
7. Rule-based Business Desk responses using local demo records
8. Guided product walkthrough

## Important interactions
- Complete a sale in POS: creates a local invoice, reduces stock and updates the selected customer's visit/spend totals.
- Receive a purchase: creates a received purchase record and increases the selected product's stock.
- Add a product/customer: updates the local catalogue or customer list.
- Reports and the Business Desk derive figures from the current local demo state.
- Overview > Reset demo restores the original seeded data after confirmation.

## Data and limitations
- All state is stored in the browser's `localStorage` key `northstar_demo_v1`.
- There are no API calls, server, authentication, real payment processing, cloud sync, tax engine or production database.
- The AI Business Desk is a transparent rule-based demonstration, not an LLM.
- The sample sales register contains seeded historical/demo transactions. Dashboard daily figures include an illustrative opening activity number; they are not a verified accounting report.
- The purchase receive flow immediately increases on-hand quantity. It is simplified and does not model approval, goods-received notes, tax, supplier invoice matching or payment settlement.
- This prototype is for product demonstration and workflow validation only. Do not use it for real business records.

## Product walkthrough
Open **Product walkthrough** from the left navigation. The guided tour explains the intended workflow and links directly to each module. It is designed to be used as an interactive tutorial while presenting the product.

## Next engineering stage
Use feedback from this prototype to finalise the MVP requirements. A production implementation will need a real domain model, backend API, transactional database, authentication/RBAC, audit logging, robust accounting and inventory invariants, offline-sync conflict handling, tested hardware integrations, backups and security review. Those are deliberately outside this no-API demonstration.
