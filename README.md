# Bayside Recon

Standalone recon site for Bayside Auto Group, live at https://adimego.github.io/bayside-recon/.

It is only Recon: the recon board and vehicle pages for all five stores (CDJR VA, Ford, KIA, Prince Frederick, CDJR MD), the approval queue, saved items, archive, reports, Wholesale, and the Admin page (accounts, roles, stores). Staff sign in, request an account, and reset passwords here too. The pricing, payment, and quote pages stay on https://adimego.github.io/bayside-payment-tool/.

## Data

- Same Supabase project as the payment tool (`ilvebrdfrtlmvizwrgdy`), with the same tables, row security, roles, and Edge Functions. Only the publishable key ships in the site.
- The vAuto importer and its workflow stay in `adimego/bayside-payment-tool`. This site reads the five feeds (`data/inventory.json`, `data/inventory-ford.json`, `data/inventory-prince-frederick.json`, `data/inventory-cdjr-md.json`, `data/inventory-kia.json`) and the thumbnails from `https://adimego.github.io/bayside-payment-tool/` (GitHub Pages sends `Access-Control-Allow-Origin: *`).
- Only pre-owned (`Used`) vehicles are synced into Recon. Wholesale stays sticky.

## RO #

The vehicle page has an optional **RO #** (repair order number) at the top of **Work items**. It is stored as text, up to 30 characters, in `recon_vehicles.ro_number`. Shop users and Admins can save, edit, or clear it in any active stage, for stores they can access. Everyone who can see the vehicle can see its RO #. The board tile shows it directly under the stock number, and the recon search matches it.

## Additional tasks

The vehicle page has an **Additional tasks** checklist below the work items. Approvers and Admins add, edit, and remove tasks in their stores. Shop users, Approvers, and Admins mark tasks done or reopen them. Sales can only view them. Tasks are separate from shop bill lines: they have no cost, do not affect metrics or stage changes, and are not included on the printed work sheet. Board tiles show the number of open tasks. The **Open Tasks** tab after the stage tabs lists active vehicles in the selected store with at least one open task. It is a view only and does not change stages, timers, totals, or reports.

## Customer work sheet

On a vehicle page, **Print work sheet** opens the customer printout. **Work to print** defaults to **Completed work**; choose **All approved work** to include completed and approved lines, with unfinished lines marked **Approved — not yet completed**. Both versions use the same store-scoped read path, available to every Recon role including Sales. Neither includes costs, internal notes, pending or declined lines, or additional tasks.

## Code

The recon code (`src/recon-ui.js`, `src/recon.js`, `src/recon-core.js`), the auth and Supabase client (`src/staff.js`), and the staff/Admin screens (`src/staff-ui.js`) are copied from the payment tool. `src/photos.js` serves thumbnails from the payment tool site. `src/app.js` is the router and home page. Supabase Auth links (confirmation, password reset) return to this site (`RECON_SITE_URL` in `src/share.js`).

## Deploy

`.github/workflows/test.yml` runs `node --test` and, on `main`, stamps `?v=<sha>` on scripts and styles and force-pushes `gh-pages`.

## Tests

- Node: `node --test`
- SQL suites in `supabase/tests/` are rollback-only and run against the shared Supabase project.

## Store Admin

A **Store Admin** is an admin for specific stores only. On the **Admin** page, a global Admin opens a user and ticks any number of stores under **Store Admin at**. Ticking a store also gives that person access to it. One person can be Store Admin at several stores, and at other stores they can see they keep only their normal roles.

At a Store Admin store they can do what an Admin can: Shop and Approver work, RO #, additional tasks, Admin moves to any stage or Wholesale, restoring archived vehicles, the Wholesale list, reports for those stores, and managing that store's users (approve, deny, deactivate, roles except Admin, store access within their stores, notification settings).

They cannot give or become a global Admin, grant Store Admin, change a global Admin or another Store Admin, change their own roles or stores, manage anyone who belongs to a store outside their Store Admin stores, change the global metrics start, delete shared saved items, or see saved quotes. The payment tool Admin page stays global-Admin only. Store Admin is stored per store in `public.user_store_admins` and enforced in the database. Removing a person's access to a store also removes Store Admin there. Pending access-request emails still go only to the existing admin address. Store Admins get approval-request emails for their stores by default, like Admins.

Checks: `supabase/tests/recon_store_admin_checks.sql` (rollback-only).

A Store Admin can manage and read only users who have at least one store, where every store belongs to that Store Admin's stores. They cannot remove a user's last store. They can approve a new pending request that has no store only by assigning it to one or more of their own stores in the same action (**Approve and assign**). Denying unassigned requests, and changing other accounts without a store, stays with global Admins. Additional checks: `supabase/tests/recon_store_admin_scope_checks.sql`.
