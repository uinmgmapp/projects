# Project Management

Project Management platform for uinmgm workplace, served at https://uinmgmapp.github.io/projects/. Used by the Implementation team to profile each customer project and confirm it will start (the electronic version of form FM-BDD-01, open / change / cancel / reinstate project).

Part 1 (this build):
- **Project profile:** code, name, customer and address, coordinator, employment type, headcount, contract period, start date, responsible units, details. Starts from a contract that Business Development handed over, or by hand.
- **Security questions:** answered during setup. Each answer can raise the risk level (low, medium, high) and names the department that checks it. Governance and Compliance can set the risk level after review.
- **Requests:** open new, change details, cancel, reinstate. Each gets a document number like 20261225-001 and keeps a copy of the profile as sent.
- **Department reviews:** Accounting and Finance, HR, Delivery, Operation, Customer Experience, IT Operation, Application Support and Governance and Compliance review at the same time, each with its own checklist. Then the project staff, the BD manager and the Managing Director approve in turn. Anyone involved can comment. Approve or send back needs the authenticator; the person who sent the request cannot review it.
- **Start:** once approved, Implementation (or sales admin) confirms the actual start date. The BD contract is marked accepted and, when the security answers say staff will handle personal data, eGRC adds a draft processing activity to its data inventory (event `projects.project.commenced`, eGRC PR #22).
- **Printout:** the form's layout with each approver's name and date in place of signatures.
- **Settings (admin):** each department's reviewer (normally the head) and backup, its checklist and when it reviews; the security questions.

Access: Admin > Employees > Access, platform `projects`, role `admin` (settings), `salesadmin` (prepares and sends requests) or `member` (sees projects). Department reviewers need no role: naming them in Settings is enough. Business Development's head, sales admin and implementation roles can see projects too.

Data lives in the core Supabase project (schema `pm`, migration `20261225300000_projects.sql` in uinmgmapp.github.io). Shared code in `src/shared` is copied from the portal repo's `packages/shared`.
