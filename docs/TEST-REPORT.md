# HRMS Portal: full functional test report

**Date:** 5 December 2026
**Result:** 89 of 89 browser scenarios passed, plus 46 of 46 automated server tests.

## How it was tested

A fresh, empty portal was started. A dummy company was then set up through the real screens, the same way a person would do it: clicking buttons and filling in forms in a Chrome browser.

**Dummy company:** Cosmo Demo Technologies Pvt Ltd

| Person | Role in the portal | Set-up |
|---|---|---|
| Neha Sharma | **Founder / Administrator** | Created by the setup wizard. No salary, so she is skipped by payroll. |
| Arjun Rao | **Reporting manager** (Head of Engineering) | Salary ₹80,000 with PF and ₹4,000 TDS. Priya reports to him. |
| Priya Nair | **Employee** (Software Engineer) | Salary ₹50,000 with PF. Reports to Arjun. |
| Karan Mehta | **Employee** (Sales Executive) | Salary ₹35,000. No manager, so the administrator approves his leave. |
| Zoya Khan | **Intern** | No salary set. Deactivated at the end of the test. |

The full automated audit is in [`e2e/audit.spec.js`](../e2e/audit.spec.js). Every run writes a fresh pass/fail log to `e2e-audit/AUDIT-LOG.md`, with screenshots in `e2e-audit/screens/`. GitHub runs the audit again on every push.

## Roles and what each one can see

| Menu | Founder/Admin | Reporting manager | Employee / Intern |
|---|:-:|:-:|:-:|
| Dashboard, My Attendance, My Leave, Payslips, Expense Claims, Holidays, Announcements, Team Directory, Profile | ✅ | ✅ | ✅ |
| **My Team**: approve the team's leave, see the team's daily attendance and monthly register (view only) | (has full admin pages instead) | ✅ | — |
| Employees, Attendance, Leave Requests, Payroll, Expense Approvals, Reports, Settings | ✅ | — | — |

A person becomes a reporting manager automatically as soon as anyone is set to report to them. This is done in **Employees → Edit → Reporting manager**. Leave from someone with no manager goes to the administrator. The administrator can always approve or reject any request.

## Scenarios checked (all passed)

### 1. Setup and sign-in
1. A new installation opens the setup wizard.
2. Setup refuses mismatched passwords.
3. Setup creates the company and the founder's admin account.
4. Setup cannot be run a second time.
5. A wrong password shows an error, and the correct password signs in.
6. Someone who is signed out and opens an admin page is sent to the login page.

### 2. Company settings (Founder/Admin)
7. Company details (email, phone, address) are saved.
8. Work rules (office start time, the "deduct pay for days without attendance" switch) are saved and stay saved after a page reload.
9. Expense categories are saved.
10. The default leave types are present: Casual 12, Sick 6, Earned 12, Unpaid.
11. A new leave type can be added, edited and deleted.
12. Departments can be added, renamed and deleted.
13. Holidays can be added (including optional holidays), edited and deleted.
14. Announcements can be posted (pinned to the top), edited and deleted.

### 3. Onboarding the team (Founder/Admin)
15. Add a manager with a salary, and get a temporary password for them.
16. Add an employee with a reporting manager and a salary that includes PF.
17. Add an employee with no manager.
18. Add an intern with no salary.
19. A duplicate email address is rejected with a clear message.
20. The employee list shows everyone, search works, and the Excel (CSV) export downloads.
21. The manager's profile lists their direct reports, and each report's profile shows their manager.
22. Circular reporting is blocked: the manager can't be set to report to their own report.
23. Edits to an employee are saved.
24. Resetting a password issues a new temporary password, and the old one stops working.

### 4. First sign-in
25–28. The manager, the employees and the intern are all forced to change their temporary password before they can do anything else.
29. The manager sees the **My Team** menu but no admin menus.
30. Employees see only the self-service menus.
31. An employee who types an admin or manager web address is sent back to the dashboard.

### 5. Employee self-service (Priya)
32. Check in (work from home) and check out. The status survives a page reload.
33. My Attendance shows the calendar and the monthly totals.
34. Leave balances are shown correctly.
35. The leave day count skips weekends: a Monday–Sunday range counts as 5 days, and Monday–Tuesday as 2.
36. A request that overlaps an existing one is refused.
37. A half-day request counts as 0.5 day.
38. A pending request can be cancelled.
39. The team leave calendar opens.
40. Expense claims can be submitted and withdrawn.
41. Holidays and announcements can be read but not edited.
42. The directory search works, shows "Reports to", and does not show bank details.
43. The profile shows the reporting manager, and personal details can be edited.
44. Change password refuses a wrong current password, then succeeds. The new password works at the next sign-in.

### 6. Reporting manager (Arjun)
45. The manager's own leave goes to the administrator for approval.
46. The dashboard's "My team today" card shows the team and the number of requests waiting for approval. The sidebar badge shows the same count.
47. Only the manager's own team's requests are listed; Karan's request does not appear.
48. Review shows the reason and the remaining balance. Approve with a note.
49. Reject with a reason.
50. The daily attendance view shows only the team, and it can't be edited.
51. The monthly register shows only the team, with no editing and no export.
52. The manager can't open admin pages.
53. Priya sees the decision, the note, and "by Arjun Rao".

### 7. Admin approvals, attendance and leave (Founder/Admin)
54. The dashboard shows headcount, pending approvals and sidebar badges.
55. All pending requests are visible, including the manager's own and Karan's.
56. Approve a request with one click.
57. Reject a request with a note.
58. Record past unpaid leave on an employee's behalf.
59. The Approved, Rejected, Cancelled and Calendar tabs work, and approved leave can be revoked.
60. Expense claims: approve one, reject one with a reason, and mark one as paid.
61. Mark an employee absent on a past day.
62. Fix a missed punch (09:30–18:30 shows as 9 hours), then clear a record.
63. A check-out time earlier than the check-in time is refused.
64. In the monthly register, clicking a day opens it for editing, and the CSV export downloads.
65. A leave balance adjustment (+2 days carried forward) is added and removed.

### 8. Payroll
66. Calculate payroll: drafts are created for staff with a salary. The founder and the intern are flagged "No salary set — not included in payroll".
67. Loss of pay is correct. Karan was absent 1 day and took 1 day of unpaid leave, so he is paid for 29 of 31 days: ₹35,000 × 29 ÷ 31 = **₹32,741.94**.
68. Adding a bonus and a note to a payslip recalculates it.
69. A deleted draft comes back when payroll is recalculated.
70. Publish a single payslip, unpublish it, then publish all.
71. The bank-transfer sheet (CSV) downloads.
72. The admin can open any payslip.
73. Priya's payslip shows PF of **₹1,800** (12% of the ₹15,000 PF ceiling), the bonus note, the ₹1,850 reimbursement and the amount in words.
74. The reimbursed expense claim now shows as Paid.
75. An employee can't open someone else's payslip.
76. The intern, who has no salary, sees a friendly "No payslips yet" message.

### 9. Reports, backup and offboarding
77. All four reports and the database backup download.
78. The employee report includes a Reporting Manager column.
79. A backup can be downloaded from Settings.
80. The activity log records every action, for example "Added employee", "Approved leave" and "Published payroll".
81. A deactivated employee can no longer sign in.
82. Restoring the backup brings back the earlier data.

### 10. Phone screens and quality
83–85. On a phone-sized screen, the menu works for all three roles and nothing spills off the side of the screen.
86. There were no browser errors anywhere during the audit.

(The original 10-step journey test, which covers the same main path with a different company, also passes.)

## What the testing found and fixed

| Finding | Fix |
|---|---|
| There was no reporting-manager hierarchy: every leave request went to the founder. | Added "Reporting manager" on each employee, a **My Team** page and a dashboard card for managers, and "approved/rejected by" on every request. Self-reporting and circular reporting are blocked. When a manager is deactivated, their team moves back to the administrator. |
| Long company names were cut off in the sidebar. | The name now wraps onto two lines. |
| The leave report labelled the review note "Admin Note", which is wrong now that managers also review. | Renamed it "Review Note" and added a "Reviewed By" column. |
| The employee report didn't show who each person reports to. | Added a "Reporting Manager" column. |

Every other failure during the test runs was in the test script itself, such as a button matched by the wrong name. The app's behaviour was correct in each of those cases. All amounts (PF, professional tax, TDS, loss of pay, reimbursements, net pay) were checked against the expected figures.

## Not covered by this test
- **Email notifications.** The portal doesn't send emails; people see requests and decisions when they sign in.
- **Multi-level approval** (manager first, then the founder). One approval is final.
- **Statutory accuracy for your state.** Professional tax and TDS amounts are whatever you enter in each salary structure. Please have your accountant confirm them.
