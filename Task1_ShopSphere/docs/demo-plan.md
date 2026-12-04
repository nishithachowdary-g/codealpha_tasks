# ShopSphere Demo Video Recording Plan (2–3 Minutes)

Use this shot list to record a concise portfolio or stakeholder walkthrough showing real end-to-end functionality.

| Segment | Duration | Route / View | Key Actions to Show |
| :--- | :--- | :--- | :--- |
| 1. Editorial Storefront & 3D Hero | 0:00 – 0:30 | `/` | Scroll hero banner with interactive Three.js minimalist sculpture, curated featured objects, and warm alabaster/forest/bronze aesthetic. |
| 2. Catalog Discovery & Product Detail | 0:30 – 0:55 | `/products`, `/products/solis-anodized-desk-lamp` | Filter by category (`Lighting`), open search, switch finish variants (`Obsidian Matte` vs `Raw Silver`), inspect stock badges. |
| 3. Guest Bag Merge & Wishlist | 0:55 – 1:25 | `BagDrawer` -> `/login` -> `/wishlist` | Add object as guest (`Bag 1`), sign in as customer, point out automatic guest-to-server cart merge + wishlist heart toggle. |
| 4. Authoritative Checkout & Order Lifecycle | 1:25 – 2:00 | `/checkout` -> `/orders/:id` | Select shipping address, review server-calculated subtotal/shipping/tax (`USD`), place order with `Idempotency-Key`, approve payment, cancel an unpaid order and inspect status timeline. |
| 5. Studio Admin Dashboard & Responsive QA | 2:00 – 2:45 | `/admin`, `/admin/products`, `/admin/orders` | Show customer `403` guard vs admin sign-in, `7 Days` revenue chart, low-stock alert panel, update variant inventory, advance order `PAID -> PROCESSING`, and toggle mobile viewport (`390px`). |
