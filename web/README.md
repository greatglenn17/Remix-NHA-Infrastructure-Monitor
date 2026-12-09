# NHA Monitor Web

A web version of the NHA Monitor app. It reads the same Firestore data as the phones
(`projects` and `records` on `nha-monitor-bulacan-2026`). Its record writes are logging, editing and deleting issues (Progress → Issues → Log issue / Edit), adding and editing a billing (Payments → Add billing / Edit), adding and editing a developer request or a letter to the contractor
(Documents → Developer Requests / Letters to Contractor), adding an order and updating its status, adding a related file and its scanned copy (Documents), uploading a subdivision plan, drawing a lot on it, naming or removing a lot, setting a plan's scale, turning or deleting it, picking the revision in use, and updating a lot's progress and billing (Progress → Lots), adding, editing and deleting a weekly report with its 24-hour weather (Progress → Weekly), uploading, replacing and deleting an abstract of the actual work (Actual Accomplishment),
for the people the app lets edit: approved Engineer Admins and Field Engineers assigned to the project, and the Super
Admin. It also adds a project (**New project** on the dashboard, for the Super Admin and Engineer Admins) and edits one (**Edit** on the Project profile card, and **Signatories** on a weekly or monthly report's print page, for the people who can edit the project). A new issue is written as the phones upload one (revision 1, logged by the signed-in name); an edit as the phones
write a change (revision up by one, a new edit time, every other field kept) together with an audit log entry with "Website" as the device, so phones take it like another phone's change.
A phone with its own unsent edit of the same issue keeps its version. The Cloud Function
`notifySuperAdminsOnAudit` pushes that audit entry to the Super Admin's phones while the project is on-going, as it does for app edits. Everything else
is read only.

- Sign-in uses the same email and password as the app.
- **Create account** on the sign-in screen registers the way the app's sign-up does: a Firebase Auth account, then
  its `users/{uid}` profile (name, position, office, and Field Engineer or Viewer). `syncUserCustomClaims` sets the
  role and alerts the Super Admin, the account waits for approval before it can edit, and the page goes back to
  sign in like the app. Trying again with the same email and password finishes a profile that never saved.
- **Profile** (in the header) is the app's "Update Profile & Position": full name, position and office, all required.
  It updates only those fields of your existing `users/{uid}` profile (an account without one sets it up in the app
  first); printed forms here use the new values at once, and phones pick them up when they next sync the profile.
- **Add billing** is the app's Add Billing / Disbursement Voucher form: name, DV No., date, period covered, what a housing
  project bills for (units × amount per lot or unit, the amount filled in from the latest billing of that type) or the gross,
  and retention. Share and balance are saved from the gross with the current contract cost, as the app saves them, with the
  app's "Payment Creation" audit entry. The scanned DV can be attached in the form (see Attachments below).
  **Land development** is billed by the amount accomplished: its form takes the gross and the amount per lot (started
  from the contract amount per lot), and its lots are the gross over that amount (`L.billedByAmount`, `L.billedUnits`;
  saved with `units` 0). The other housing types stay whole lots or units × amount.
- **What is billed never passes the work done** (`L.billingAheadErrors`, the phone's `BillingAbstract.aheadErrors`): a
  new billing with a housing type, or an edit that raises one, is refused when the billed share of its part
  (Land Acquisition, Land Development, Housing Construction: its billings over the part's contract amount) or of all
  parts (over the contract cost) would be higher than the actual, at 2 decimals; equal is allowed. The actual is the
  latest uploaded abstract's (Actual Accomplishment: its parts folded to the three lines, a line without a part at 0,
  and its overall) once the project has one, and the message names it ("of the abstract as of Mar 14, 2025", then
  "Upload the newer abstract first, or lower this billing."); a project without an abstract keeps the latest weekly
  report's. A part's contract amount is the bar chart's in force, else the Scope of Works' (`L.partAmounts`). Billings
  without a type (an advance payment) are not counted, and a billing already saved can still be corrected.
- **The next abstract can be made in the app instead of uploaded**: **New abstract** on the Actual Accomplishment
  tab (`#/p/<id>/actual/new`), once the project has an abstract. The works, quantities, units, unit costs and amounts
  are those of the latest abstract dated before the picked "As of" date, and its TO DATE is the new PREVIOUS. The
  engineer types only each pay item's THIS PERIOD quantity; the amounts, percentages, to date, balance, equivalent
  units, subtotals and grand total follow the sheet's formulas (`L.nextAbstractRows`, the phone's
  `ProjectAbstracts.nextRows`), except that TO DATE % is the to date amount over the row's amount (the sheet adds
  the rounded percentages), so a finished line reads 100.00%. It is filed like an upload, without a file. The latest date picked again is made
  again from the one before it, starting from what was typed for it. An abstract whose subtotals do not add up from
  its items cannot be continued: the next one is uploaded.
- **An unfinished New abstract is kept, and the last save can be undone** (website only; both are kept in the
  browser's own storage, per account and project, so they are not on another computer or on the phone). What is
  typed in the New abstract form is a draft from the first quantity typed (`L.nextAbstractDraft`): **Close** leaves
  the form, the tab's button then reads **Continue abstract** and opens it as it was left, even after the browser
  was closed; saving or **Discard** drops it. After an upload or a New abstract is saved, **Undo last save** on the
  tab takes it back after asking (`L.abstractUndoEdit`): the abstract it replaced comes back, or the new one is
  removed when its date had none, with the audit entry of an update or a delete, and the project's actual follows.
  Undo is offered only while the abstract is still as that save left it. An abstract of another date is never
  replaced by a save: every date stays in the tab's **As of** list.
- **The billing abstract is printed before the billing, from the Actual Accomplishment tab**, not from a billing: the
  contractor attaches it to the billing it asks for. **Print billing abstract** on the tab, for anyone who can open
  it, opens `#/p/<id>/print/apa-<as-of date>`: the abstract shown there in the district's billing format
  (`P.billingAbstractHtml`, the phone's `BlueBookForms.billingAbstract`), a landscape A4 sheet with each line (1 land
  acquisition, 2 land development, 3.1 Milestone 1 at 80% and 3.2 Milestone 2 at 20% of housing) as its contract
  quantity, unit cost and amount, what was billed before, in this billing and to date as quantity, amount and share,
  subtotals and the grand total. It has neither BALANCE nor equivalent-units columns. It is signed by its own four
  (`P.billingSignatories`, the project's `billing*` fields): Prepared by, Checked by, Reviewed by and Recommending
  Approval. A community facility has no lots or units to bill by: its billing abstract is Print abstract's sheet (the
  abstract's own rows, target and actual) under SUMMARY OF WORK ACCOMPLISHED and the period covered, with these four
  signers, and only the period is typed. Its figures (`L.billingAbstract`,
  the phone's `BillingAbstract.of`):
  - **The part amounts** are the uploaded abstract's own, its parts' contract amounts by accomplishment line
    (`L.abstractLineAmounts`), not the bar chart's or the Scope of Works'. A line without an amount is left out.
  - **Previous** is the gross of the saved billings of that billing type dated on or before the abstract's "As of"
    date (a billing without a date is not counted).
  - **This billing** is typed in the boxes above the sheet and never saved: "Period covered", "Land acquisition
    (lots)", "Land development (lots)", "Milestone 1 (units)" and "Milestone 2 (units)". A line the abstract has no
    amount for has no box. Lots and units become an amount as quantity x (line amount / the project's Number of Units,
    else its saleable lots), at 2 decimals. A blank, unreadable or negative figure is 0. Only
    the sheet redraws as they are typed, and they survive a redraw for an arriving record (kept on the page), but not
    leaving the page.
  - **The heading** is "SUMMARY OF WORK ACCOMPLISHED", or "ABSTRACT OF MILESTONE ACCOMPLISHMENT" when only Milestone 1 or 2 units are typed (a housing construction billing), as on the phone; under it, "Period covered: ..." when one is typed, else "As of October 30, 2026". The target is the
    bar chart's plan on the "As of" date, else the project's stored target, and the actual is the abstract's own
    overall actual, both as on Print abstract (it is not what is billed to date; that is the grand total's TO DATE).
    Prepared, Checked and Approved by are the monthly report's signatories.
- **Edit** on a billing is the same form with the billing filled in. A changed gross recomputes its share and moves its
  own balance and every later billing's by the difference, as the app's `editedBillings` does, all in one transaction
  with an "Updated billing" audit entry for each billing saved. "Later" is the order shown (by date); the phone uses the
  order added, which differs only for a back-dated billing. The scanned DV stays attached.
- **Delete billing**, in that form, asks first, then marks the record `isDeleted` (one revision up) as a phone's delete
  does. Like the phone (from v2.8.14) it also gives the deleted gross back to every later billing's balance, and
  writes the app's "Payment Deletion" audit entry.
- **New letter** and **Edit** on a letter to the contractor (Documents → Letters to Contractor) are the app's Letter to
  contractor form: its date and subject, the date the contractor received it, the action the contractor took and
  the date of the reply, with the app's "Letter to Contractor" audit entry. An old "Letter to Contractor No. N" document
  has no Edit here: the phone turns it into a letter on its first edit. The receiving copy and the reply letter can be attached in the form; picking one fills its date with today when blank, as the phone does.
- **Edit** on a developer request is the app's Developer request form for one already logged: request type, details and
  the request, received and packaged dates ("Packaged today" fills the last), with the app's "Developer Request" audit
  entry.
- **Add request** (same card) is the app's New developer request form: the request, plus the details of the order it
  asks for (work suspension, continuance, resumption, variation order or time extension). Save adds the request and
  files that order in Documents as Pending, named and worded as the phone does (`L.orderDocument`), with the app's
  "Developer Request" and "Document Upload" audit entries, all in one batch. A continuance names the suspension it
  continues (the highest-numbered one unless another is picked) and starts the day after it and its continuances end;
  the End date follows the days typed; a Partial suspension picks the bar chart items it pauses; a time extension for
  a suspension starts with the days the approved suspensions stopped work.
- **Add** on the order cards (Documents → Suspension / Resumption, Time Extensions, Variation Orders) is the app's Add
  Document form for that kind of order: the same order details as Add request, filed as Pending with the app's
  "Document Upload" audit entry.
- **Update status** on an order is the app's Update status form: Pending, Submitted, Signed, Notarized or Approved, and
  the remarks. A suspension's End date moves its Duration, and a Duration, Effectivity, End, Date Approved or Items
  field dropped from the remarks is put back (`L.keepOrderFields`), so the schedule and the cost keep reading it. As on
  the phone, only the Super Admin and Engineer Admins set or undo Approved and delete an order; a Field Engineer
  updates one that is not yet approved. A changed status gets the app's "Updated document status" audit entry; a
  remarks-only edit and a delete get none, as on the phone. A suspension's form also has **Add continuance of work
  suspension**. The same form attaches the order's copy (the approved, signed one once approved), also to an order
  already approved; the phone shows it as the order's file.
- **Checklist** on each developer request opens the requirements checklist for packaging it (`checklists.js`):
  MC 2022-083 Annex G-1 to G-8 for the orders (G-9 for the specific condition under a WSO, CWSO or force majeure
  CTE; a CTE's annex picked from the reason in its details) and MC 2021-027 Checklists 1 to 7 for a CBIA billing (by
  what it bills). It is a guide only and is never printed in the memo; the ticks are the user's own, in
  `users/{uid}/checklists/{requestUuid}`. Billings use the office's own billing checklists instead (GLENN, 2026-12-09):
  CBIA Checklists 1 to 8, the bid-out contracts' Checklists 1 to 7 and Additional Checklist (Annex A to H), and the
  infrastructure / community facility contracts' Checklists 1 to 5. A housing project's billing opens CBIA first, or
  bid-out once its billing memo was set to Contract; any other project's opens infrastructure / community facility;
  the one for what it bills is picked, and any of the 21 can be chosen. Each billing under Payments has **Checklist**
  too (ticks in `users/{uid}/checklists/{billingUuid}`). **Print** saves the ticks and opens the checklist on its circular's form
  (`checklistHtml`, `#/p/<id>/print/checklist-<request>`; the phone prints the same sheet): the project's lines, the
  order's number, the ticked items marked, the signers' blocks to sign, and an Annex G-9 page when any of it is ticked.
- **Memo** sits on the contractor's request under Developer Requests (website only, Super Admin only): a WSO, CWSO,
  WRO, CTE or VO request opens the memo for the order it asks for (`M.orderOfRequest`: its number, else the latest of
  that type) with that request's letter, and a billing request once a billing was saved from it. A request whose order
  is not recorded yet has no Memo button. The memo on a work suspension, continuance or resumption order makes the memorandum recommending it for approval as an editable Word file (`memo.js`), on the
  district's letterhead (`shared/memo-template.docx`, the district's own WRO memo with its body taken out: `{{BODY}}`
  is where the memo goes, `{{RUNNING}}` the later pages' header). The contractual data and every order before it come
  from the records, in date order, then the variation orders, time extensions and revised cost, duration and
  completion, the order itself last "(This WRO)". MC 2020-053 picks the signatories from the contract cost and the days
  suspended with this order (`M.suspensionChain`; a resumption goes to whoever approved the suspension it ends), and
  FOR adds THRU when the General Manager approves. The justification is drafted from the records (the contractor's
  letter is the latest request of that type), with the affected housing units for a housing project, for the engineer
  to check; the names, positions and offices typed are kept in the user's own `users/{uid}/memo/signatories`, not
  in the code.
- The memo on a time extension or a variation order makes the
  MC 2021-028 memo for it (Annex E-2 / F-2; E-1 / F-1 above PhP 50M, with THRU): the same contractual data, then a
  Revision of Contract table of every approved CTE (days, revised duration and completion) or VO (amount, revised
  cost, items), the current one marked "(This CTE)" / "(This V.O.)". A CTE for a suspension names the suspension
  orders its days cover (those earlier CTEs did not). A VO gives its amount and the revised cost in words, its percent
  of the original cost, the additive VOs' total against the 10% limit (on the form), and for an additive VO the
  Certified Budget Allocation block (FMD, FSG) and the funds line. Signatories by cost alone (`M.costChain`).
  **Download letter** makes the letter granting the CTE or approving the VO, from the approver, with the contractor's
  receipt and conforme; the addressee is kept per project in `users/{uid}/memo/contractor-{projectUuid}`.
- **Memo** on a billing under Payments (Super Admin only) makes the memo recommending it for payment, worded as the
  district's own (`M.billingMemo`): CBIA housing ("Claim for payment for the Nth Progress Billing", land 50/40/10% of
  MC 2021-027, land development by developed lots, M1/M2 by housing units, the contract cost and the notarized MOA) or
  a bid contract ("Claim for release of payment", its share of the current contract cost per the SWA, or the 15%
  advance under R.A. 9184 or 12009). Over PhP 50M it goes FOR the General Manager THRU the Regional Manager, else FOR
  the Regional Manager; the District signs it. Subject and body are editable (`**text**` prints in bold); the format,
  notarized date and law are kept per project in the same `contractor-{projectUuid}` document; the date comes first
  from the Memorandum of Agreement or Contract Agreement under Related Files (a yyyy-MM-dd in its reference).
- In every memo and letter the signatures are table rows that cannot split (Prepared/Checked side by side, then
  Recommending Approval and Approved centered), so the page turns only between rows and no page ends with a big
  blank. The General Manager prints with no office line.
- **Draft with AI** in that form sends the Project Engineer's Insight (optional: what the letter leaves out), the contractor's scanned letter (the PDF or photo attached to the latest
  developer request of that type) and the memo's records (`M.factsText`) to the callable Cloud Function
  `draftMemoJustification` (`functions/memoDraft.js`), which has Claude write the justification in the memos' style
  and list what it could not confirm. The function refuses anyone without the `SUPER_ADMIN` claim, makes at most 50
  drafts a day for the office (`memo_drafts/{day}`, closed to clients), and uses Claude Sonnet 5.5 unless
  `MEMO_MODEL` in `functions/.env` names another model; the form can pick Opus 5.5 instead, and high effort instead of medium, for either (the function takes only these). The API key is a Functions secret, set once with
  `firebase functions:secrets:set ANTHROPIC_API_KEY` (typed at the prompt; never in a file or commit), then
  `firebase deploy --only functions:draftMemoJustification,hosting`. Without the key, or offline, the draft from the
  records stays and the form says why.
- **Add file** on Documents → Related Files is the app's Add Related Project Document form: one of its document types
  or a title typed in, a reference, the status, remarks and the scanned copy, with the app's "Uploaded project
  document" audit entry. **Attach copy** / **Edit** on a file attaches, replaces or removes its scanned copy, with the
  app's "Uploaded file attachment" audit entry, or deletes the entry (no audit entry, as on the phone). As on the
  phone, a related file's status and remarks cannot be changed after it is added.
- **Upload plan** (Progress → Lots), for the Super Admin and an Engineer Admin who can edit the project (the app's
  MANAGE_SDP_PLANS roles: `L.canManagePlans`), is the app's plan upload (`planForm`, `L.planUpload`): the plan PDF as
  the next revision of the site on screen, which becomes the one in use, or as the first plan of another site under
  the contract, naming the first site when it has no name yet. It writes the `sdp_plans` record with the app's
  "Document Upload" audit entry. A revised plan starts with no lots. The plan must be a PDF.
- **Add lot** (Progress → Lots), for the people who can edit the project, shows the whole plan page: click each corner
  of the lot in order (**Undo corner** takes the last one back), then **Save lot** for the app's lot form (`lotForm`,
  `L.newLot`): use, block, lot number, housing unit, area (worked out from the plan's scale when it has one, else the
  app's 50) and remarks. A road lot or an easement goes by one number. It writes the `sdp_lots` record with the app's
  "Lot Created" audit entry, and the next lot can be drawn straight away; **Done** leaves. Unlike the phone, a block
  and lot another lot already has is refused here too. Corners are placed with a pointer only.
- **Name & use** on a lot's card is the lot's use, block and lot from the app's lot form (`L.lotNameSave`, with the
  app's "Lot Use Changed" and "Lot Renamed" audit entries), and **Remove lot**, which takes the lot off the plan on
  every phone (`L.lotRemoved`, "Lot Deactivated"); its progress and billing history stay in the audit log.
- **The plan's own tools** (Progress → Lots; put away while a lot is being drawn) are the phone's plan header and
  plan menu (`bindPlanTools`). The scale sits under the plan's name (on a phone, under the plan with the plan's links
  and the search, so the plan comes first), Find lots beside Add lot, and the rest fold
  under **Plan setup** beside the scale (a button that shows `#plan-tools`, a row of outlined buttons under the
  toolbar), which stays open while the page redraws:
  - **Scale**, for the people who can edit the project (`scaleForm`, `L.planScale`): the number printed after
    "SCALE 1:" (10 to 100000). The areas of the lots nobody typed an area for (blank, the add form's 50, or what the
    last scale gave) are worked out from it, with the app's "Project Edit" audit entry. When the PDF cannot be read
    only the scale is saved. Everyone else sees the scale once it is set.
  - **Turn plan**, for the same people (`L.planTurned`): a quarter turn clockwise on every phone and here; the lots
    keep their place on the page, and nothing is logged, as on the phone.
  - **The revision in use** (the menu in place of the plan's name when the site has more than one revision), for the
    `L.canManagePlans` roles (`L.planInUse`): the one picked is switched on and the site's others off, with a
    "Project Edit" audit entry that names the version (the phone's names its local id).
  - **Delete plan**, for the same roles (`deletePlan`, `L.planDeleted`): after a confirmation, the plan and the lots,
    roads, lot progress and inspections under it are marked deleted, as the phone's delete uploads them, with the
    app's "Document Deletion" audit entry. The records under the plan go first, in batches, then the plan, so a delete
    that stops partway leaves the plan listed and Delete plan again finishes it. A site
    with an earlier revision then shows that one.
  - **Print area**, for anyone who can edit the project (`L.planFrame`): the whole page is shown with a dashed box
    around what prints now; click one corner of the plan area, then the opposite corner, or pick **Whole page** or
    **Fit to lots** (no saved frame: the box around the lots). The frame is saved on the plan as the phone saves it
    (`frame`, four page fractions), on a turned plan too, and nothing is logged, as on the phone. The viewer, the
    print and the phone all show the plan cut to it.
  - **Make v_n_ its own site**, for the `L.canManagePlans` roles (`ownSiteForm`, `L.planOwnSite`): the plan on screen,
    uploaded as a revision, becomes version 1, in use, of a new site, and its lots, progress and inspections go with
    it. When the site it leaves has no name yet, that site is named too (on its other plans). One write, with the
    app's "Project Edit" audit entry. The phone's Undo for this is not here: to put a plan back, ask on the phone.
- **Renumber Block _n_** (or **Number lots**, for a lot without a name) on a lot's card is the app's renumber panel
  (`renumCard`, `L.blockNumbers`, `L.lotsRenumbered`): the lot's whole block is picked, and a click on the plan adds
  a lot or takes one out. Type the block as the plan names it and its first lot, pick odd / even rows or
  consecutive, and flip the end or the row it starts from; each lot shows the number it would get, worked out from
  where the lots sit on the plan as it is turned (`BlockNumbering` on the phone, ported line for line). **Save
  numbers** writes the block and lot numbers in one write with the app's one "Lot Geometry Changed" entry, marks a
  found lot as checked against the plan, and leaves the panel open for the next block. It warns about names two lots
  share and about other lots already in the block typed, and does not stop either, as on the phone. The phone's line
  about blocks that still have the app's numbers is left out (the website does not draw their dashed outline).
- **Edit outline** on a lot's card (`L.lotOutline`): the whole page is shown with the lot's corners as dots. Drag a
  corner to move it, click to add a corner after the last, Undo corner takes the last one off, and **Save outline**
  writes the corners onto the same lot, so its name, progress, billing and inspections stay, with a "Lot Geometry
  Changed" audit entry. An area nobody typed is worked out again from the plan's scale. A corner can be dragged while
  a new lot is being drawn too. The phone has no such tool: its Edit geometry starts a new lot.
- **Find lots** beside Add lot, for the `L.canManagePlans` roles, is the app's lot finder (`findLots`,
  `planScan`, `L.findLots`, `L.lotNames`, `L.foundLots`; `LotDetector` and `PlanLabels` on the phone, ported line for
  line). The plan PDF's first page is drawn about 3200 pixels across in the browser, every closed outline of the
  common lot size is a lot, larger clean rectangles inside the site are open spaces or facilities, and each lot takes
  the block and lot printed on the plan when both can be read. A review says what was found before anything is saved:
  **Add lots**, or **Add lots and larger areas**. Found lots are saved as the phone saves them ("Auto-detected", with
  the area the plan's scale gives), 200 a write, with the app's one "Lot Created" entry. Earlier found lots with no
  progress yet are replaced; lots drawn by hand, renumbered, or with progress stay, and nothing is added on top of
  them. A scanned plan has no clear outlines and finds nothing. **Remove found lots (_n_)**, for anyone who can edit
  the project, takes the found lots without progress off again (`L.foundLotsRemoved`, "Lot Deactivated").
- **Trace with a click**, in the Add lot bar, is the phone's tap-to-add (`L.traceLot`): a click inside a closed outline
  on the plan traces it and opens the lot's form; a click on a lot already there, or where the lines do not close,
  says so. It works on a turned plan too.
- **Update progress** on a lot's card (Progress → Lots) is the app's lot Construction & Billing form without the lot's
  name and use (those are Name & use): the progress band (a road lot's state and its drainage), construction status,
  current activity, remarks, the lot's photos (remove some, add more), and the M1 (80%) and M2 (20%) billing marks
  with their reference and remarks. Save writes the lot's `sdp_lot_progress` record (`L.lotSave`), or adds it when the
  lot has none yet, with the app's "Construction Progress Update" and "Developer Billing Update" audit entries. Those
  entries name the lot by its label; the phone's name it by an id only that phone has. A photo added here has no
  "Block X Lot Y" stamp.
- **Record inspection** on a lot's card is the app's formal inspection (`inspectLot`, `L.lotInspection`): the progress
  band, status, activity, contractor and field remarks. It adds an `sdp_lot_inspections` record (the snapshot, with
  the lot's billing as it stands) and the app's "Inspection Snapshot Recorded" audit entry, and sets the lot's own
  progress to match, its remarks reading "Snapshot recorded: ...". **History & details** lists a lot's inspections,
  latest first, with the change since the one before (`L.lotInspections`). Unlike the phone, the lot's start and
  target dates are kept. The progress and the snapshot are two writes: if the second fails, record it again.
- **Select more lots** on a lot's card is the app's group select: click lots on the plan to add or remove them, then
  **Update progress** gives them all one progress, status, activity and remarks (`groupProgress`,
  `L.lotsProgressSave`; each lot keeps its dates, contractor, photos and billing, and gets its own audit entry), or
  **Set use** gives them one use after a confirmation (`groupUse`, `L.lotsUseSave`, one "Lot Use Changed" entry). A
  lot that already has the values is not written. The lots go 100 a write, so a save that stops partway leaves the
  earlier lots saved; saving again finishes the rest.
- **Attachments**: the billing, developer request and letter forms take a photo or a PDF for the scanned DV, the
  developer's request letter, the receiving copy and the reply letter. On Save the file is uploaded where the phones
  keep attachments, `attachments/<projectUuid>/<id>.jpg|.pdf`, and the record gets its `nhafile:` reference: a PDF as it
  is (under 20 MB), anything else as a JPEG no larger than 2500 px on its longest side, as the phone stores a scan.
  storage.rules already lets an assigned writer add these, and uploads through the Firebase SDK need no bucket CORS
  setting (that is only for reading file bytes). An attached file can be replaced, or removed with the "Remove the
  attached file" box.
- **Files stay in the bucket.** A delete or an edit (a deleted record, plan or project, a replaced or removed
  attachment, a photo taken off a weekly report) leaves the old file in Storage, as the phone does
  (`Attachments.collectGarbage` only clears the phone's own copies): a deleted record can come back, for example the
  order guard puts back an approved order a Field Engineer deleted, and it must still find its file. storage.rules
  lets only the Super Admin delete a file, and lets an assigned writer overwrite one only with the same bytes (a
  retried upload). A file uploaded for a record that then fails to save stays too.
- **New weekly report** (Progress → Weekly) is the app's weekly report form without its weather step:
  the week (7 days from the first day picked, the Saturday of this week to start), the three accomplishment lines,
  manpower, equipment, activities, issues and **Add photos** (a title for each photo picked). With an approved bar chart the targets are its plan for the week's last
  day and have no boxes; without one they are typed, weighted by the Scope of Works. Save adds the `weekly_reports`
  record (`L.newWeeklyReport`), sets the project's target and actual accomplishment, and writes the
  app's "Report Creation" audit entry. Photos picked in the form are uploaded, then saved with the report, and the
  first becomes the project's card photo; picked on **Edit**, they go after the report's own. The form has the week's 24-hour
  **Weather** too, saved with the report in the same Save. Rows without a name or description are not saved. Unlike the phone, the form keeps no draft.
  A new report's Actual % boxes, where it has them, start from the report of the latest week
  (`L.carriedActuals`).
- **A week takes its Actual % from the latest abstract on or before its last day** (`L.abstractForWeek`,
  `L.abstractLineActuals`; the phone's `ProjectAbstracts.forWeek`): the three lines' actuals are that abstract's parts
  (0.00 for a line it has no part for) and the form says "Actual % is from the abstract as of Nov 6, 2026 (Actual
  Accomplishment tab)." It follows the week picked, for a new report and a saved one, and Save stores those figures
  as the report's. A week before the first abstract is typed as before. The report's overall is each line by its
  weight, so it can differ from the sheet's by 0.01 (the sheet adds two rounded figures). The form no longer reads an
  Excel file itself: the abstract is uploaded on the Actual Accomplishment tab.
- **A Community Facility's weekly accomplishment is its abstract's works**, not the three housing lines
  (`L.weeklyLines`; the phone's `AddWeeklyReportDialog`). With an abstract on or before the week's last day, each
  work of the abstract (its parts: I. General Requirements, II. ...) is a line: its weight is the work's amount of
  all works', its Actual % the work's own Sub-Total to date, and its Target % the approved bar chart's plan for the
  chart items that belong to the work, by their amounts. A chart item belongs to the work whose name, or one of
  whose rows' names, it is most like (`L.workOf`, `L.nameLikeness`), so "Construction of Guard House" on the chart
  counts under Architectural Works, where the abstract has it; a work with no chart item has a target of 0. Before
  the first abstract the lines are the chart's own items (the Scope of Works' without a chart) and the actuals are
  typed. Its reports are read back as saved (`L.accomplishmentOf(json, true)`), on the Weekly tab and both printed
  forms. The Actual Accomplishment tab's Target / Actual table lists the same works (`L.abstractStanding`; the
  phone's `ProjectAbstracts.standing`). A Housing Project is unchanged.
- **The abstract reader takes the office-building layout too** (`apa-excel.js`; the phone's `AbstractExcel`): works
  numbered I, II, III instead of 1, 2, 3, "Sub-Total (...)" and "GRAND TOTAL" written in the item no. column,
  "Original" and "V.O.#1" columns under QUANTITY, UNIT COST and AMOUNT (the last one is read), and a sub-item's
  number ("6.1.") where its description starts.
- **A figure that is automatic has no box** in the form's Weekly accomplishment part. A line has a Target % box only
  when the week has no approved bar chart plan, and an Actual % box only when no abstract is filed on or before the
  week's last day; with both, the line is not shown at all. The part keeps its heading, the bar chart and abstract
  notes and the "Overall: target, actual, variance" line, so the engineer sees what will be saved. The automatic
  values sit in hidden inputs with the boxes' own `data-target` / `data-actual` attributes, so what is saved, the
  audit entries and the project's figures are as before.
- **Actual Accomplishment** (the project's third tab, `#/p/<id>/actual[/<as-of date>]`, shown for every project) holds
  the district's Abstract of Physical Accomplishment of the actual work, the "As of" one. **Upload abstract (Excel)**,
  for the people who can edit the project, reads the .xlsx in the browser (`apa-excel.js`, the port of
  `util/AbstractExcel.kt`; change both together): the "As of" date and every row with a description under the
  ITEM NO. header down to the GRAND TOTAL, each as its kind (part, group, item, subtotal, total), item no.,
  description, quantity, unit, unit cost, amount, PREVIOUS / THIS PERIOD / TO DATE as quantity, amount and % (0 to
  100), the balance, and the sheet's last three columns: under the header "EQUIVALENT TO 370 UNITS" (the number
  varies; it is the read's `equivUnits`, 0 on a sheet without that header), each row's PREVIOUS, TO DATE and BALANCE
  in equivalent units (`equiv`, at 2 decimals). Amounts are kept at 2 decimals, quantities at 4, an empty cell as
  null. An item no. Excel stored with a float tail ("2.2000000000000002" for a typed 2.2) is read as the number at 6
  decimals ("2.2"). A part's figures are those of its own subtotal row, as the sheet prints them
  (`L.abstractParts`). The billing format, a file without an
  abstract and an abstract without an "As of" date are refused, each with its own message (`L.abstractProblem`).
  - **The record** is a `project_abstracts` record (`L.newAbstractRecord`, the phone's `ProjectAbstract` row): `asOf`
    (yyyy-MM-dd), `overallPct` (the grand total's % to date; without one the parts' by their amounts), `rowsJson`
    (those rows), `fileName`, `uploadedBy` and `equivUnits` (the N of "EQUIVALENT TO N UNITS"; a record from before
    the column, or from a sheet without it, counts as 0). The file itself is not kept. Every upload stays under its
    "As of" date;
    uploading a date already filed asks first, then replaces that record (`saveEdits`) instead of adding a second.
    The audit entries are the phone's: "Abstract Upload", "Updated abstract" and "Deleted abstract" (`L.abstractAudit`,
    `L.deletedAbstractAudit`).
  - **The tab** opens on the latest abstract; the **As of** menu picks an earlier one. Under the date a small table
    (`L.abstractStanding`, the phone's `ProjectAbstracts.standing`) gives Target, Actual and +/- for Land
    Acquisition, Land Development, Housing Construction and Overall. A line's target is the weekly form's: the
    approved bar chart's plan for that line on the "As of" date ("-" without a chart); the overall target is the
    chart's plan that day, else the project's stored target. The actuals are the abstract's. +/- is the actual less
    the target, each at 2 decimals, with its sign ("+4.66%", "-7.58%", "0.00%"; "-" without a target). Under it,
    on screen only (never printed, and not in the Monthly view), **In lots and units** (`L.unitsStanding`, the
    phone's `BillingAbstract.inUnits`) puts the abstract's to date in the billing abstract's lots and units: at each
    line's amount over N (the billing abstract's units), the Contract (N), Done to date, Billed and Can still bill
    (whole) of Land acquisition, Land development and Milestone 1 (80%) and 2 (20%), the housing to date filling
    Milestone 1 first. Billed is every saved billing of that type for the latest abstract, those dated up to its "As
    of" for an older one. A line without an amount is left out. A Community Facility has no such table: it is for a
    Housing Project only. The file's name and who uploaded it follow, then every pay item in the sheet's columns (`P.abstractItemsHtml`): each part
    folds, groups are headings, subtotals are bold, and the grand total comes last. The table ends at TO DATE, as the
    printed abstracts do: the BALANCE and equivalent-units columns are read and kept on the record but not shown
    (the phone's table ends at TO DATE too). On a laptop or wider (a window of about 1,180px or more) the 15 columns
    fit the page with nothing to scroll: the type follows the card's width (down to a 12px floor) and the headings
    wrap. On a narrower window (a tablet, a phone) the table keeps its 13px type and scrolls sideways inside its card.
  - **Weekly | Monthly**, a switch at the top of the tab once the project has an abstract; from 1440px the two are
    links under Actual Accomplishment in the sidebar and the switch is hidden. In both, the card's heading row
    (`apaHead`) holds "As of", the control that picks the date and, in Weekly, Upload abstract (Excel), Undo last save
    and New abstract at the right. Weekly is the tab as
    described here. **Monthly** (`#/p/<id>/actual/monthly[/<date>]`) is the abstract of a month, computed from the
    filed ones and never saved (`L.monthlyAbstract`, the phone's `ProjectAbstracts.monthly`). Its **As of** date box
    starts at today; changing it moves the address. TO DATE is the latest abstract filed on or before that date:
    every row is its row, with its own quantity, unit, unit cost, amount, TO DATE and balance. PREVIOUS is the TO DATE
    of the latest abstract filed by the last day of the month before, row by row (the first row not yet matched with
    the same kind, item no. and name); 0 where that abstract has no such row or an empty cell, or when none was filed
    by then. THIS PERIOD is TO DATE less PREVIOUS (quantities at 4 decimals, amounts and % at 2). A cell with no TO
    DATE stays empty. A line under the date names the two abstracts (`L.monthlyAbstractNote`): "To date is the
    abstract as of Nov 13, 2026. Previous is the abstract as of Oct 30, 2026.", or "... Previous is zero: no
    abstract was filed by the end of the month before." A date before the first abstract says "No abstract is filed
    on or before Sep 29, 2026."; an empty date box, "Pick the date of the monthly abstract." Below are the same
    Target / Actual / +/- table (the target is the bar chart's plan on the picked date) and the same pay items
    table, without the File and Uploaded by lines. Its one link, **Print abstract**
    (`#/p/<id>/print/monthly-<date>`), prints the same sheet as the weekly one from the computed abstract. Monthly
    has no Upload, New abstract, Print billing abstract or Delete.
  - **Two abstracts print from the tab**, for anyone who can open it. **Print abstract** is the abstract of the
    actual work, the detailed one, made every week and at month end: `#/p/<id>/print/abstract-<as-of date>`
    (`P.actualAbstractHtml`, the phone's `BlueBookForms.actualAbstract`), a landscape A4 sheet with the same top as
    the billing format (project, contract, target, actual, advance/slippage; the target is the tab's Overall target
    for the "As of" date and the actual the abstract's own; the contract's own cost, duration and completion date,
    with REVISED CONTRACT COST / DURATION / COMPLETION DATE lines once a variation order or time extension is
    approved, the duration as "360 C.D. + 291 C.D. (T.E. 1) = 651 C.D."), then every row of the abstract in its columns up to TO
    DATE (neither printed abstract has BALANCE columns, nor has the tab's table), the header rows repeating on each
    page. An abstract in terms of a variation order prints as its sheet: "Original" beside "V.O.#1" under QTY, UNIT
    COST and AMOUNT (each row's `was`, read from an upload made since this was added; the tab's own table shows the
    V.O. figures only). Then the Prepared by / Checked by / Approved by signatures (the monthly
    report's signatories). **Print billing abstract**, made when the contractor asks for a billing, is described
    under the billings above. "Save as PDF" names them "Abstract of Physical Accomplishment - As of <date>" and
    "Billing Abstract - As of <date>".
    **Delete**, for the people who can edit, asks first and marks the record deleted.
  - **The uploaded abstract is the project's actual accomplishment** (`L.projectActualAfter`, the phone's
    `ProjectAbstracts.projectActualAfter`): saving or deleting one sets the project's actual, in the same write, to
    the latest abstract's overall (by "As of" date, then the last saved); with none left, to the latest weekly
    report's. While a project has an abstract, a weekly report saved here moves only the project's target. A project
    that never had one works as before.
- **Edit** on a weekly report opens the same form on the saved report (`L.weeklyStart`, `L.editedWeeklyReport`), with
  the app's "Edited Weekly Report" audit entry. The project's target and actual follow a report added or edited here
  only when no other report is for a later week, so a late entry or a fix to an older week does not set the project
  back (the phone's rule, `WeekRange.isLatest`). The week's label is kept unless its first day is changed; then weather logged for days outside the new week
  is dropped. Photos, the rest of the weather, and remarks the form has no box for are left as saved. **Delete
  report** (Super Admin and Engineer Admins, as on the phone) asks first, marks the record deleted with the app's
  "Deleted Weekly Report" audit entry, and moves the project's site photo to the newest one left.
- **New project** (dashboard, for the Super Admin and Engineer Admins: the app's CREATE_PROJECT roles,
  `L.canCreateProject`) is the app's New project form: name, location, implementing office, contractor, type, land
  area, number of units, the scope of works (the total is the original contract cost and each item's weight its
  share), the contract duration, the date started, the assigned staff, and "Already completed" with the actual
  completion date and final accomplishment. Save writes the `projects` document a phone would upload
  (`L.newProject`: revision 1, the creator the only assigned account, as firestore.rules requires of anyone but the
  Super Admin), then the app's "Project Creation" audit entry, and opens the project. The audit entry goes second
  because the rules read the saved project before they let a record in; if it fails the project stands without it.
  A project with the same name and location (ignoring case and spacing) among those the account can see is refused,
  as on the phone. A blank duration is 365 days here for both the saved duration and the completion date (the phone
  saves 365 days but shows the start date as the completion date). firestore.rules has the same
  role rule and wants the creator named as `createdByUid`. Assigning other people stays on the phone.
- **Edit** on the Project profile card (Summary), for the people who can edit the project (the app's EDIT_PROJECT
  roles), opens the same form on the saved project (`L.projectStart`), with the Project Profile's projected
  beneficiaries, board resolution, notice of award and notice to proceed, and without the assigned staff. Save
  writes only the fields the form changed (`L.editedProject`), one revision up, with the app's "Project Edit" audit
  entry; a land area or scope of works the form would spell differently is left as saved until its box is changed,
  and saving with nothing changed writes nothing. The revised cost and the revised completion date are not the
  form's to change. **Mark as completed** (shown until work done reaches 100%) sets the target and actual to the
  final accomplishment and the revised completion date to the actual completion date. There is no duplicate name
  check on an edit, as on the phone.
- **Bar chart** (`#/p/<id>/chart`, the section after Progress; website only, where the phone has a form) is the
  approved bar chart as the contractor's sheet (`chartBody`, `chartSheet`): a tab per chart, and per item its
  Description, Cost, % and Days, then each month's 30 day cells (a line and a label every five), and under them the
  total and each month's and the cumulative accomplishment (%) and cash flow, which follow every change at once.
  Anyone who can open the project sees it. The Super Admin and an Engineer Admin who can edit the project (the app's
  MANAGE_BAR_CHART roles and the rules: `L.canEditChart`) edit it there, and **Edit** on the Summary's Approved bar
  chart card opens it: **Paint with** picks Work, one of the chart's colours or Erase, and a click on a day, or a
  drag across an item's row, paints the days from the one pressed to the one under the pointer, or clears them when
  the first already had what is picked (`L.paintDays`; a touch paints on a tap only, so a finger can scroll the
  sheet); an item's **Days** opens its bar(s) as From month and day, To month and day (a month is 30 days from the
  start date); **Add month** draws one more month (Undo takes it back), **−**, **+** and **Fit** under the sheet zoom it (Fit: the whole chart across the screen; for viewers too), and **Revised chart** adds a chart. A revised chart's items also
  take a name and a cost in the sheet, with **Add item** and a remove button on each, for a revision that changes
  the money; the original keeps the Scope of Works' (or the Excel file's).
  **Colours** are the chart's own (`colors` on a version, `marks` of [from day, to day, colour] on an item, saved
  only where there are any; the phone keeps them through its own saves and does not draw them). **Add colour** makes
  one, to be named by whoever draws the chart (a suspension, a time extension, a variation order), recoloured, and
  said to be days of work or not: an item's cost is spread over its bar, so the days of a colour with no work leave
  the bar and those of a colour of work join it (`L.dayFills` is what each day shows, `L.colorWork` and
  `L.dropColor` the tick and the removal). A revised chart starts with the colours and coloured days of the chart
  before it. Nothing about them is read from the Documents. The legend is under the sheet and on the print.
  **A suspension** is drawn once on the **Whole project** row above the items (editors only): dragged with a colour
  of no work, those days are put into every item that still has work on or after them (`L.suspendDays`,
  `L.insertDays`), an item under way being cut there and its later work, like the items not started, moving later by
  as many days, so no day of work is lost and the months follow. The row shows the days of no work that an item has
  (`L.suspendedFills`); the same days dragged there again, or with Erase, are taken out and the work moves back
  (`L.removeDays`, never from an item that works on them). On one item's row it does the same for that item, while
  **Days with no work move the later work** is ticked; unticked, such days only take the item's work off them.
  **Add column**, among the tools, puts an empty day where a day is clicked: clicked on the Whole project row, into
  every item that still has work from there on; on an item's row, into that item only (`L.suspendDays` with no
  colour), the later work moving a day. One click is one column, so they are counted by hand. **Remove column**
  takes the clicked day out the same way and moves the work back, unless there is work on it. **Undo** takes back
  the presses on the sheet one at a time (a column, or days painted; the page keeps the last 50), until anything
  else on the chart is changed. Pointing at a day shows it and the project's planned % by the end of it
  (`L.chartPctOn`, the S-curve to the day), for viewers too. The sheet's headings are dates counted from the
  start date (`L.chartDayDate`): each month's 30 days as a range, and every fifth day as the date it falls on. The
  print keeps the office form's 1st Month and 5 to 30.
  The errors that keep Save off are the app's (`L.chartErrors`): a name, the contract total, a revised chart's date,
  bars that read, on a revised chart a name of its own for every item (a Partial suspension and the item targets go
  by name), and a name for every colour. The original chart totals the original contract, a revised one the original
  or the current, and the latest revised one the current: with an approved Variation Order the chart in force must
  total the revised contract (the phone's form has the same rule). The line under the sheet says how the open
  chart's total stands against it (`L.chartTotalNote`). Save writes `barChartJson` in the phone's shape
  (`L.chartJson`), one revision up, with the app's "Bar Chart" audit entry; deleting the only chart removes it.
  Until Save or **Discard changes**, an edit is kept in the browser (`L.chartKept`, for the chart it was made from
  only), so it survives a reload, and Print waits for the save, as it draws the saved chart.
  **Import from Excel (.xlsx)** is the app's import (`chart-excel.js`, the port of `util/BarChartExcel.kt`; change
  both together): it reads the contractor's workbook in the browser, nothing is uploaded, and replaces the open
  chart's items with the sheet's items and their bars from the coloured cells. The headings vary by project, so it
  takes "ITEM NO.", "ITEMS" or a bare "NO." on DESCRIPTION's row ("ITEM DESCRIPTION" too), "Amount" or "COST (PHP)", "Duration", "NO. OF DAYS" or "DAYS", "Month 1" or "1st Month", and
  stops at the total's row. A month is 6 cells of 5 days, or as many cells as lie from the "Month 1" heading to "Month 2"
  (30 in a sheet drawn a day to a cell, whose bars then come in to the day). A legend above the header, a coloured cell
  with "<name> (no work)" in the cell after it, names a colour no work is done on (a suspension): its cells on an item's
  row come in as that colour's days and the chart takes the legend's colours (the phone app leaves them out of the bar). Where a bar's stretches hold the month's share of the item, as the office's sheet does, a
  stretch's days are its part of the item's days (21 days are drawn as 4 cells), ending with the month where the bar goes
  on from the next month's first cell, and the other colours on the row, the
  suspensions, are not bars; without the shares every coloured cell is 5 days. A workbook with several chart sheets
  asks which one, and an item whose bars do not cover its Duration column is named. A chart with no items is refused. A first chart not saved yet starts from the Scope of Works items and says the import replaces them; the project's Scope of Works is never changed by the chart.
- **Print** on that page and on the Summary's card, for anyone who can open the project, opens `#/p/<id>/print/chart-<n>` (0 the original;
  the chart in force first, the others by the chips above the sheet): the office's bar chart / S-curve with cash
  flow (`P.barChartPages`; website only), without its PERT/CPM network, which the app has no data
  for. It is one long sheet cut into landscape pages to tape side by side, as a poster is: the title, the project's
  details, the chart and the signers run across the whole length, and each page is its own slice. **Pages to join**
  (1 to 6; a page for every eight months unless picked) sets the length, **Paper** A3 (the A4 page enlarged) or A4;
  both are kept in the browser. A sheet taller than the page (many items) is drawn wider and shrunk onto it. On the screen the whole sheet is
  shrunk to fit, the cuts as dashed lines; **Full size** shows it as printed, scrolled sideways. The
  chart is one SVG (`P.barChartSvg`): each item's cost, share and days, its days of work in green and its
  coloured days in the chart's colours on 30-day months of 5-day cells with each month's share of the project on
  them, the S-curve over the bars, the monthly and cumulative accomplishment and cash flow under the total, and the
  legend of the colours. Its signers are the billing abstract's four (**Signatories**) and an Approved by line.
- **Delete project** in that form, for the Super Admin and an Engineer Admin who can edit the project (the app's
  DELETE_PROJECT roles, on a project that is not view-only: `L.canDeleteProject`). It asks first, then marks the
  project document deleted the way a phone uploads a delete (`L.deletedProject`); the document and its records stay
  in the cloud, and every phone and this website drop the project. No audit entry is written: the phone's names no
  project, so it never reaches the cloud either; the document keeps who deleted it and when.
- **Delete issue** in the Edit issue form (Progress → Issues), for the Super Admin and Engineer Admins, the app's
  DELETE_ISSUE roles (`L.canDeleteIssue`; firestore.rules refuses anyone else's delete of an issue or a report). It asks first, marks the record
  deleted, as the phones sync a delete, and writes the app's "Issue Deletion" audit entry (`L.deletedIssueAudit`).
- **Assign** on the Project profile card, for the Super Admin only (`L.canAssign`, as in the app and the rules), is
  the app's assignment checklist on its own (`assignForm`): every account by name, with its role, ticked when the
  project is assigned to it; an assigned uid with no account stays listed by its uid. Save writes `assignedUids`
  (those already assigned keep their place) and `assignedStaff`, their names (`L.assignmentFields`), one revision up,
  with the "Project Edit" audit entry. The `syncProjectAssignmentToRecords` cloud function then copies the list to the
  project's records, as after an assignment made on a phone; the emulators do not run it. If the account list
  cannot be loaded there is no Save, so an empty list can never clear the project.
- **Copy files to Google Drive** at the foot of the Project profile card, for the Super Admin only (`L.canAssign`),
  copies the project's photos and PDFs into the Drive of the Google account picked in the sign-in window
  (`driveForm`, `web/drive.js`): `NHA Monitor / <project> / Weekly Reports / <first day> to <last day>` for a report's
  photos (numbered in the report's order, named by their captions), then `Billings`, `Documents`,
  `Letters to Contractor`, `Developer Requests`, `Subdivision Plan`. It is a one-way copy: Firebase stays the working
  store, and nothing is read back, renamed or deleted in Drive. Everything it makes is tagged (`appProperties`), so a
  later run finds its folders wherever they were moved and skips the files already there; a file or folder put in the
  bin is copied again. A file Storage cannot give is named and left out. The sign-in asks only for `drive.file`
  (the files this site makes), and the token lives in the page for the copy and is never saved. The phone's
  **Copy files to Google Drive** (Project profile card, Super Admin) opens `#/p/<project>/drive` here, which shows this dialog.
  It needs the one-time Google setup below; until then the dialog says Drive is not set up.
- **Signatories** on the print page of a weekly or a monthly report, for the people who can edit the project, is the
  app's signatories form: name, position and office for Prepared by, Checked by and Noted by, with the app's
  suggested positions and offices as buttons under each box (any other text can be typed). It starts with what the sheet shows
  (`P.weeklySignatories`, `P.monthlySignatories`). Save writes the fields that differ to the project
  (`L.signatoryFields`), one revision up, with the app's "Project Edit" audit entry, and the sheet redraws. Prepared
  by is shared by both reports; the weekly report has its own checker and noter. The phone asks for them each time
  it prints and saves them then; here they are saved with the button, and a viewer prints what is saved. On the
  billing abstract's print page the form is "Billing abstract signatories": Prepared by (the contractor's, typed),
  Checked by, Reviewed by and Recommending Approval, saved only to the project's `billing*` fields; blank, they are
  the contractor, the signed-in engineer and the monthly report's Checked by and Noted by.
- **Recommendations** on a monthly report's print page, for the people who can edit the project, is the text printed
  under VIII. Recommendations. It is kept in the month's `monthly_reports` record, which the phones print from too:
  the first save makes the record as the app's `submitMonthlyReport` does (`L.newMonthlyRecord`: the month's last
  weekly figures, prepared by the signed-in name), a later one changes only the text; each writes the app's audit
  entry (`L.monthlyAudit`). The phone's own monthly form (`AddMonthlyReportDialog`) has no button that opens it and
  no recommendations box, and its workable-day counts are printed nowhere, so the rest of that form is not here.
- **Monthly inspection report** on the Monthly view (`inspectionView`): **Create inspection report** until the month's
  report is saved once, then a one-line summary with **Edit** and **Print inspection report** (Print waits for Create,
  so it never goes out with no photos chosen). Create and Edit open the form: next month's planned activities (an empty
  row to type in is always last), the month's accident and lost-time counts, and **Photos to print**, the month's
  weekly reports with their photos to tick (none ticked to start; saved in week order). The open form waits in
  `page.mir` until Save, so a sync's redraw keeps it; it is saved as `inspectionJson` (`L.inspectionJson`, read back
  with `L.inspectionOf`, whose `created` says it was saved once) on the month's `monthly_reports` record, made as
  Recommendations makes it when there is none. The phone's Monthly tab does the same (`MonthlyInspectionDialog`).
  Print opens `#/p/<id>/print/mir-<yyyy-mm>` (`P.monthlyInspectionHtml`, `BlueBookForms.monthlyInspection`); left
  blank, the typed parts print as lines to write on.
- **Edit photos** / **Add photos** on a weekly report (Progress → Weekly reports → a row's Details, and each album under
  Photos) is the app's photo strip for a report already saved: a title for each photo, take one off, add more (stored
  as the phone stores a site photo, a JPEG no larger than 2048 px). Save rewrites the report's two photo columns with
  the app's "Edited Weekly Report" audit entry and, in the same transaction, points the project's card photo
  (`latestUpdatePhotoUrl` on `projects/{id}`, one revision up) at the newest report photo left, as the app's
  `refreshSitePhoto` does. A photo added here, or in the report's form, takes
  its time and GPS from the file's EXIF as the phone does (`L.exifDetail`, read before the photo is shrunk, which drops
  it; neither when the file holds none) and has no geo-tag stamp.
- **Photos** opens with a notice when a weekly report lists a photo Storage cannot give (`loadMissingPhotos`,
  `L.missingPhotos`): how many, and each report by its week, with **Edit photos** for the people who can edit, to take
  the photo off and add it again. It reads the addresses the gallery already asks for, so it costs no extra request. A
  file that is gone and one this account cannot open look the same, and a photo a phone has not uploaded yet is counted
  until that phone syncs and the page is reloaded. Phones before v2.8.17 deleted weekly report photos a day after they
  were added; this is how to find them. shortcut: one project at a time, on its Photos tab; the dashboard does not
  say which projects have any.
- **Delete request** and **Delete letter**, in those forms, ask first, then mark the record `isDeleted` (one revision up)
  as a phone's delete is uploaded, with the app's audit entry for that deletion.
- **Weather is in the weekly report form** (`weatherPad`), as on the phone, and saved with the report's `_weather`
  rows in the one Save; the Weather tab shows it, and takes only the contractor's declared unworkable days (below), which do not depend on it. A new report saves all 7 days, Fair unless painted. An edit
  rewrites only the days painted, with the app's "Modified report and weather" audit entry; the other stored days
  stay exactly as they were. A day with no log shows as Fair in the form, so painting it (a preset, Whole day or an
  hour, Fair included) counts as a change and saves it. Weather painted follows its date when the week is changed.
- **Unworkable days** (Weather, Monthly view; `unworkableBlock`, the phone's UnworkableDaysCard): a day is unworkable
  only when the contractor declared it, by letter or only by telling the engineer, for **rain** or **heat index**;
  the weather log is not used for it. Each declared day's planned work is the approved bar chart's, as `planOn`
  counts it (`L.plannedWorkOn`): that day's cumulative % less the day before's, by item. `L.unworkableMonth` gives
  the summary, the planned work by item, the month's contract days less the declared ones (workable) and the note
  ("The contractor declared no unworkable days for …", or which days, carrying what % of planned work). Writers
  click a day to cycle it rain (✓), heat index (HI), none, say how the contractor told them, and Save: one
  `unworkable_declarations` record a month (`L.newDeclarationRecord`): `month` (yyyy-MM), `declaredDaysJson`
  ([{ date, reason: RAIN | HEAT }]) and `notice`; saving again edits it (`saveEdits`). The audit entry is
  "Unworkable Days" (`L.declarationAudit`). The monthly report's section V lists every contract month to the
  report's: workable days (its contract days not declared), unworkable days (declared), % OF PLANNED WORK on them,
  and the month's note as a remark.
- **Sidebar** (`drawSide`, drawn by `route` and again when the open project's name loads): from 768px wide the
  window has a sidebar under the header with **All projects**, the open project's six sections under its name, its
  **Audit log** (for those who may read it; the address is still `#/p/<id>/documents/audit-log`, and the Documents chip
  for it shows only under 768px), and **Users** for the Super Admin. It takes the place of the project's tab row, which stays under 768px (phones). It is
  an 80px rail of icons over short names up to 1439px and 208px with full names from 1440px, chosen by the window's
  width alone (no button, nothing remembered). At 208px the open section's views (Progress: Weekly, Monthly, Lots for housing, Photos,
  Weather, Issues, `progressViews`; Documents: its six, `CHIPS.documents`; Actual Accomplishment: Weekly and Monthly, once
  the project has an abstract) are indented links under it, each with its
  chip's count as a number (the words in its tooltip), and the chip row on that page (Actual Accomplishment: its switch) is hidden (it stays under 1440px).
  Only the open section's views show, so the sidebar fits a laptop's window. The audit log is never the Documents view
  remembered: it opens only by its own address. Hidden when signed out and on a print view (`#/p/<id>/print/...`).
  Every address works as before; only the links to them moved.
- **Users** (Super Admin only, in the sidebar; in the header under 768px) is the app's "Manage users & roles": approve a new account, give one of
  Engineer Admin, Field Engineer, Viewer or Super Viewer, and turn "See all projects" on or off. Each change is one
  `users/{uid}` update, as the app writes it; `syncUserCustomClaims` updates that person's access. A role change asks
  first ("Change Maria Santos to Viewer?"); Approve and "See all projects" apply at once.
- **Saved line** (`savedNote`): once a save has gone through, "Saved. Phones get it on their next sync." shows at the
  foot of the window until the next key or click or until another page opens, and is said to screen readers through the
  status line. It is not printed. Every form's
  Save calls it, and so do the saves without a form (the plan tools, renumbering a block, a redrawn lot outline). A
  failed save shows its error instead. Deletes show no line, and the Users screen and the abstracts keep their own.
- Roles come from the same custom claims. The Super Admin, Super Viewers and accounts with
  "See all projects" see every project. Everyone else sees only the projects assigned to them.
  Unassigned projects are tagged **View only**, except for Super Viewers (same as the app).
- Screens: the dashboard (project count, total cost, status pills, attention filters, search, project cards with their own
  Work done and Billed; portfolio averages are deliberately not shown) and six project sections (tabs on a phone, sidebar links from 768px):
  - **Summary**: profile, key dates with the revised completion from approved orders, contract
    cost, latest weekly report, open issues, status of payment, and the lots status card (the six
    `SdpSummary` bands) for housing projects.
  - **Progress**: weekly reports (all sections and photos), monthly reports by month, every
    photo, and for housing projects the **Lots** of each site's plan in use: one line with the phone's figures (saleable lots, M1 and M2 billed, not billed, completed, average
    progress), its search and filters, and the plan PDF with each lot coloured over it, as on the phone (drag to move, Ctrl/⌘ + wheel
    or pinch to zoom, the zoom bar, double-click for 250%). Click a lot for its card, and "History & details" for its
    status, billing and photos. The filters dim the lots that do not match; billed lots have a dashed blue edge. **Weather** shows each logged day as the phone's 24-hour clock, by weekly report
    (7 days) or by month. **Issues** lists the logged site issues newest first, with the phone's search and
    its All / Critical / Pending / Overdue / Resolved chips.
  - **Bar chart**: the approved bar chart as a sheet, items down and a cell a day across, with the chart's own
    colours and the monthly and cumulative % and cash flow; those who manage the chart edit it there (above).
  - **Actual Accomplishment**: the uploaded abstracts of the actual work, every pay item as in Excel (see above).
  - **Payments**: the billing list with retention, housing units and the attached files.
  - **Documents**: suspension/resumption orders, time extensions, variation orders, letters to
    the contractor, developer requests and related files, each with its scan. The **Audit log**
    (who changed what, newest first, with the phone's search and filter chips) shows for the
    Super Admin, Engineer Admins and Field Engineers, not for viewers (same as the app).
- **Print** (from a weekly report, or a month on the Monthly view): the A4 weekly or monthly
  Project Engineer's Report laid out as the phone prints it (`BlueBookPrint.kt`,
  `BlueBookForms.kt`). Choose "Save as PDF" in the print window to keep it.
- **Monthly Inspection Report** print (Print inspection report on the Monthly view): MIR No. (the contract month), the
  contract figures as of month end, the month's weather by day (each day's most common 8 AM–4 PM condition; NO WORK on
  the days the contractor declared unworkable; workable days are the month's other contract days), planned and actual against the last weekly report before the month, manpower averaged over
  the month's weekly reports (man-days: each week's count times its days in the month not marked no work), equipment
  from the last one that lists any, their activities, the month's issues and letters to the contractor (reference
  numbers left to write), the photos ticked on the Monthly view, and Prepared by / Noted by from the monthly signatories.
- **Project Profile** print (Print on the Summary's profile card): the A4 Project Profile sheet as the phone prints it,
  with the orders under their headings and the person printing as "Prepared By".
- **Status of Construction** print (Print on the Lots view): the plan PDF's first page inside its frame, each lot
  coloured by progress, and the legend of units per band, for one site or all sites on one landscape or portrait
  page, as the phone prints it. The PDF is drawn by pdf.js 4.10.38, bundled in `web/vendor/pdfjs/` (Apache 2.0, see
  `licenses/pdfjs-Apache-2.0.txt`; its standard fonts carry their own licences).
- **Downloads** on the print pages, besides Print: **Excel** for the abstract, the billing abstract and the bar
  chart, **Word** for the weekly and monthly reports, the Monthly Inspection Report and the Project Profile, and
  **PDF** for all of them. PDF is the print window's "Save as PDF" (a page cannot write a PDF itself). Excel and Word
  are made in the browser by `shared/export.js`. The Excel is the sheet as laid out, with merged cells, bold, fills
  and borders, and the figures as numbers. The bar chart's Excel is an item a row with its bars as filled 5-day cells,
  which Import from Excel reads back. The Word file is a single-file web page Word opens as a document, with its
  pictures. The phone's print preview runs the same file (the app's assets take `web/shared`), so change it once.

The layouts, type and components follow the Android app (`app/src/main/java/com/example/ui/`).
The colours are a dark "command center" palette (a #0B0F17 canvas with a faint dot grid, #111827
panels) with emerald / amber / rose status colours. The site is always dark, even on a device set
to light mode. The dashboard's attention counts use the app's ProjectAttention
thresholds. IBM Plex Sans (text) and IBM Plex Mono (figures: `L.isFigure`) are bundled in `web/fonts/` (SIL Open Font License, see `licenses/IBM-Plex-OFL.txt`).
The icons are Material Symbols from Google Fonts. See `DESIGN.md` at the repo root for the tokens.

Plain HTML and JavaScript modules. There is no build step. The Firebase JS SDK 10.12.2 loads from
Google's CDN. `logic.js` holds the rules copied from the Android app (contract cost, days left,
net amounts...). Each rule names the Kotlin it mirrors.

## Run locally (emulators, no live data)

You need Node and the Firebase CLI. The emulators also need Java; Android Studio's
`jbr\bin` works. From the repo root:

```bash
firebase emulators:start --only auth,firestore,storage,hosting --project demo-nha
```

In a second terminal:

```bash
node web/emulator/seed.mjs
```

Open http://127.0.0.1:5000/?emulator and sign in with one of the test accounts listed at the top of
`web/emulator/seed.mjs`. Without `?emulator` the page talks to the live project.

Tests for the copied rules:

```bash
node --test "web/*.test.mjs"
```

## One-time setup for the live project

1. Done on 2026-11-07: the Web app "NHA Monitor Web" is registered and its config is in
   `web/firebase-config.js`. These values are public by design, and the security rules protect
   the data. To print the config again:
   `firebase apps:sdkconfig WEB 1:1091951535339:web:9f23ffea71ebca0f868aae`.
2. Authentication > Settings > **Authorized domains**: `nha-monitor-bulacan-2026.web.app` and
   `localhost` are there by default. Add any custom domain you use.

## Copy to Google Drive: one-time Google setup

Done by the owner of the Google Cloud project, once. Until `driveClientId` is filled in, the copy says it is not set up.

1. Open https://console.cloud.google.com and pick the project `nha-monitor-bulacan-2026` (the Firebase project).
2. **APIs & Services > Library**: find **Google Drive API** and press **Enable**.
3. **APIs & Services > OAuth consent screen** (Google Auth Platform): app name `NHA Monitor`, your email as support
   and developer contact, audience **External**. Under **Data access** add the scope `.../auth/drive.file`. Then
   either press **Publish app** (this scope needs no Google review), or leave it in Testing and add, under
   **Audience > Test users**, each Google account that will receive the files.
4. **APIs & Services > Credentials > Create credentials > OAuth client ID**, type **Web application**, name
   `NHA Monitor Web`. Under **Authorized redirect URIs** add exactly
   `https://nha-monitor-bulacan-2026.web.app/drive-auth.html` (and `http://127.0.0.1:5000/drive-auth.html` to try it
   on the emulators). Create it and copy the **Client ID** (it ends in `.apps.googleusercontent.com`; the client
   secret is not used).
5. Paste the Client ID into `driveClientId` in `web/firebase-config.js` and deploy the site.

The sign-in opens in its own window and comes back to `drive-auth.html`, which hands the answer to the waiting page
(`BroadcastChannel`) and closes. No Google script is loaded and the Content-Security-Policy is unchanged
(`www.googleapis.com` is already allowed for data).

## Security headers

`firebase.json` sends a Content-Security-Policy (scripts only from this site and `www.gstatic.com`,
data only from `*.googleapis.com`, no frames, and the site cannot be framed), plus
`X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a Permissions-Policy. The
`127.0.0.1` entries in the policy are only for the local emulators. If you add a script, font,
image or API host, add it to the policy too or the browser will block it. Auth is started with
`initializeAuth` and no popup/redirect helper, so no Google sign-in iframe is needed.

## Deploy

`firebase.json` now serves `web/` (it used to serve the old `public/` prototype, which pointed
at another Firebase project). Deploy hosting only:

```bash
firebase deploy --only hosting --project nha-monitor-bulacan-2026
```

The site is then live at https://nha-monitor-bulacan-2026.web.app. Rules and functions are not
touched by this command.

## Not on the site yet

Roads (`sdp_roads`) are neither shown nor drawn: the phone cannot draw one any more (its road form is never opened),
and a road on a plan is a lot whose use is Road Lot.
