// The documentary requirements checklists of NHA MC 2022-083 (Annex G-1 to G-9, orders) and MC 2021-027 (CBIA
// billings), shown on a developer request as a guide for packaging it. GLENN, 2026-12-09: a guide only, never listed
// in the memo.

const BONDS = "Notarized conformity of the contractor's bondsman / endorsement or extension of bonds with the receipt of premium payment (Performance and Advance Payment Bond), with the Certificate Authorizing Registration issued by the Insurance Commission";
const SCHEMATIC = 'Schematic map based on the latest approved Site Development Plan showing the affected housing units and land development components';
const BAR_CHART = 'Copy of the latest approved Bar Chart showing the percentage of affected item/s of work';
const CTE_CONTRACTOR = ['Request letter / written notice', "Sworn contractor's quit claim (Annex G-10)", `${BONDS}`, 'Latest approved PERT-CPM and Bar Chart', 'Proposed revised PERT-CPM and Bar Chart'];
const VO_LISTS = [
  ['Documents from the original contract', ['Approved plans', 'Approved Schedule of Bid Rates and Item of Work', 'Approved Summary of Cost Estimates',
    'Approved Detailed Unit Cost Derivation', 'Design analysis / computation', 'Site Evaluation Report (design and build, and land development contracts)',
    'Approved technical specifications']],
  ['Documents for the proposed variation order', ['Plans showing the item/s for the VO', 'Detailed drawing showing the item/s for the VO',
    'Latest Abstract of Physical Accomplishment (APA)', 'Abstract of additive / deductive VO', 'Abstract of negotiation signed by NHA and the contractor',
    'Detailed Unit Cost Derivation', 'Certification from LGUs, government agencies or other entities, if they require the changes or additional works',
    'Canvass of prices for new materials / items of work, as applicable', 'Other documents as deemed necessary']],
];
/** Annex G-9, the additional supporting documents for a specific condition, by condition. */
const G9 = ['Annex G-9: supporting documents for the specific condition, as applicable', [
  ['Delay in the payment of progress billings', ['Monthly Accomplishment Report', 'Certified copy of disbursement vouchers / progress billings',
    'Certification from the Accounting Department of payments made for the progress billings']],
  ['Inaccessible site or work obstruction', ['Photos of the obstructions (MWSS / PLDT / MERALCO facilities, etc.)', 'Relevant documents: permits issued, communications, minutes of meetings']],
  ['Construction plans or drawings not provided', ['Justification / explanation from the implementing unit for not providing the plans']],
  ['Construction materials unavailable', ['Photos showing the effect of the unavailable materials', 'Certification from DTI and the supplier that the materials or substitutes are not available in the market']],
  ['Road right-of-way problem', ['Photos of the site with the RROW problem', 'Certified copy of payments / vouchers for the RROW acquisition',
    'Certified copy of the Permit to Enter', 'Approved parcellary survey showing the RROW against the affected works']],
  ['Force majeure', ['Certification from the barangay and/or LGU confirming the force majeure']],
  ['Variation order: extra work / change order', ['Site instruction or site memorandum telling the developer to suspend the work affected by the VO']],
].map(([name, items]) => ({ name, items }))];

const list = (id, title, groups, extra = null) => ({ id, title, groups: groups.map(([name, items]) => ({ name, items })), extra });
const BILLING_NHA = ['Memorandum recommending payment', 'Disbursement Voucher', 'Summary of Payment Estimate'];

export const CHECKLISTS = [
  list('G-1', 'Annex G-1: Work Suspension Order', [
    ['From the contractor', ['Request letter / written notice', 'Certification issued by another agency, as applicable', 'Supporting documents for the specific condition (Annex G-9), as applicable', `${BONDS}, if the contract has expired`]],
    ['From NHA', ['Memorandum of proposal (Annex A6)', 'Work Suspension Order, 3 copies (Annex A1-A5)', SCHEMATIC, BAR_CHART]]], G9),
  list('G-2', 'Annex G-2: Continuance of Work Suspension Order', [
    ['From the contractor', ['Request letter / written notice', 'Certification issued by another agency, as applicable', `${BONDS}, if the contract has expired`]],
    ['From NHA', ['Memorandum of proposal (Annex B6)', 'CWSO for approval, 3 copies (Annex B1-B5)', 'Copy of the LATEST approved WSO or CWSO', SCHEMATIC, BAR_CHART]]], G9),
  list('G-3', 'Annex G-3: Work Resumption Order', [
    ['From the contractor', ['Request letter / written notice', 'Certification issued by another agency, as applicable']],
    ['From NHA', ['Memorandum of proposal (Annex C2)', 'WRO for approval, 3 copies (Annex C1)', 'Copy of the LATEST approved WSO or CWSO', SCHEMATIC, BAR_CHART]]]),
  list('G-4', 'Annex G-4: Time extension due to rainy / unworkable days', [
    ['From the contractor', [...CTE_CONTRACTOR, 'Certification / monthly weather report from PAGASA', 'Photos with timestamp', 'Project weather chart signed by the Project Engineer', 'Project logbook']],
    ['From NHA', ['Memorandum of proposal (Annex E1-E2)', 'Approved Monthly Time Suspension Report']]]),
  list('G-5', 'Annex G-5: Time extension due to force majeure', [
    ['From the contractor', [...CTE_CONTRACTOR, 'Photos with timestamp', 'Certification from the barangay and/or LGU']],
    ['From NHA', ['Memorandum of proposal (Annex E1-E2)']]], G9),
  list('G-6', 'Annex G-6: Time extension due to issued work suspension order/s', [
    ['From the contractor', CTE_CONTRACTOR],
    ['From NHA', ['Memorandum of proposal (Annex E1-E2)', 'Copy of the LATEST approved WRO related to the claim']]]),
  list('G-7', 'Annex G-7: Variation Order', [
    ['From the contractor', ['Request letter / written notice']],
    ['From NHA', ['Memorandum of proposal (Annex F1-F2)', 'Validated detailed computation for the proposed VO', 'Certificate of Fund Allotment (CFA), if with cost implication']],
    ...VO_LISTS]),
  list('G-8', 'Annex G-8: Variation Order with time extension', [
    ['From the contractor', CTE_CONTRACTOR.map(x => x.replace('Proposed revised', 'Revised'))],
    ['From NHA', ['Memorandum of proposal (Annex F3-F4)', 'Validated detailed computation for the proposed VO', 'Certificate of Fund Allotment (CFA), if with cost implication']],
    ...VO_LISTS]),
  list('CBIA-1', 'Checklist 1: CBIA land, first billing (first 50% of the cost of land)', [
    ['From the contractor', ['Letter request for payment', "Contractor's affidavit with documentary stamp", "Contractor's performance securing declaration / cash, check, letter of credit, bank certificate or surety bond, if applicable",
      'Contract agreement between the CA and the developer', 'Letter of intent', 'Certified true copy of the land title from the RD (mother TCT)', "Certified true copy of the tax declaration from the Assessor's Office",
      'Deed of Absolute Sale', 'MGB assessment report', 'Clearance from PHIVOLCS']],
    ['From NHA', [BILLING_NHA[0], 'Tripartite agreement among NHA, the landowner, the developer / contractor and the community association',
      'Letter of Guaranty to finance the acquisition of completed house and lot units', ...BILLING_NHA.slice(1), 'Project profile',
      'NHA Board Resolution on the project site and entitlement of families', 'Request for Fund Allotment and Certificate of Availability of Funds',
      'Notice to Proceed and Notice of Award', 'Proof of application for the Development Permit, received by the LGU']]]),
  list('CBIA-2', 'Checklist 2: CBIA land, succeeding billing (remaining 50% of the cost of land)', [
    ['From the contractor', ['Letter request for payment', "Contractor's affidavit with documentary stamp", 'Certified true copy of the land title from the RD (mother TCT)',
      'While the title is being transferred to NHA: surety bond callable on demand (40% of the cost of land)', 'Once transferred: certified true copy of the TCT in the name of NHA (10% of the cost of land)',
      'Deed of Absolute Sale', 'ECC electronic application received by DENR-EMB']],
    ['From NHA', [...BILLING_NHA, 'Project profile', 'Appraisal of the raw land (government and two accredited appraisers)', 'Proof of application for the Development Permit, received by the LGU']]]),
  list('CBIA-3', 'Checklist 3: CBIA land development', [
    ['From the contractor', ['Letter request for payment', "Contractor's affidavit with documentary stamp", "Contractor's performance securing declaration / cash, check, letter of credit, bank certificate or surety bond, if applicable",
      'Contract agreement between the CA and the developer', 'Letter of intent', 'Affidavit of undertaking to ensure compliance with the TOR', 'Plan indicating the location of the accomplished items of work',
      'Photos', 'Proof of application for the Certificate of Land Use, received by the LGU']],
    ['From NHA', [BILLING_NHA[0], 'Tripartite agreement among NHA, the landowner, the developer / contractor and the community association',
      'Accomplishment report with certification from the District / Project Office', ...BILLING_NHA.slice(1), 'Statement of Work Accomplished (SWA)',
      'Certification that the boundary, topographic and structural survey and subdivision plans were verified on site and the TCTs checked', 'Technical evaluation of the units billed',
      'Project profile', 'Request for Fund Allotment and Certificate of Availability of Funds']]]),
  list('CBIA-4', 'Checklist 4: CBIA housing units', [
    ['From the contractor', ['Letter request for payment', "Contractor's affidavit with documentary stamp", "Extension of the contractor's performance securing declaration / cash, check, letter of credit, bank certificate or surety bond, if applicable",
      'Affidavit of undertaking to ensure compliance with the TOR', 'Plan indicating the location of the accomplished items of work', 'Photos']],
    ['From NHA', [BILLING_NHA[0], 'Accomplishment report with certification from the District / Project Office', ...BILLING_NHA.slice(1), 'Abstract of Milestone Accomplishment (AMA)',
      'Technical evaluation of the units claimed', 'Project profile', 'Masterlist of beneficiaries from the LGU', 'Proof of application for the Building Permit, received by the LGU']]]),
  list('CBIA-5', 'Checklist 5: CBIA multi-storey building, progress billing (not less than 20% for the first)', [
    ['From the contractor', ['Letter request for payment', "Contractor's affidavit with documentary stamp", "Contractor's performance securing declaration / cash, check, letter of credit, bank certificate or surety bond, if applicable",
      'Affidavit of undertaking to ensure compliance with the TOR', 'Plan indicating the location of the accomplished items of work', 'Photos']],
    ['From NHA', [BILLING_NHA[0], 'Accomplishment report with certification from the District / Project Office', ...BILLING_NHA.slice(1), 'Abstract of Milestone Accomplishment (AMA)',
      'Technical evaluation of the units billed', 'Project profile', 'Proof of application for the Building Permit, received by the LGU',
      'Proof of application for the Development Permit, received by the LGU / electronic copy of the ECC application, if applicable']]]),
  list('CBIA-6', 'Checklist 6: CBIA final billing (housing units / low-rise buildings)', [
    ['From the contractor', ['Letter request for payment', "Contractor's affidavit with documentary stamp", 'Approved as-built plan', 'Occupancy Permit and Certificate of Fire Safety Inspection, if applicable',
      'Affidavit of undertaking to ensure compliance with the TOR', 'Plan indicating the location of the accomplished items of work', 'Approved subdivision development plan (LMB)', 'Photos',
      'Approved ECC', 'Deed of conveyance of the residential area']],
    ['From NHA', [BILLING_NHA[0], 'Accomplishment report with certification from the District / Project Office', ...BILLING_NHA.slice(1), 'Statement of Work Accomplished (SWA), if applicable',
      'Technical evaluation of the units billed', 'Project profile', 'CPES rating report, if applicable', "Contractor's compliance with the CARs / CAPs assessed by the implementing unit, as applicable",
      'GSO certification on the as-built plan submitted', 'Project inspection and completion report by the Acceptance Committee',
      "GSO certification of custody of the individual TCTs in NHA's name and individual tax declarations (CCTs for LRBs)",
      'Individual Acceptance Report of the house and lot units by the beneficiaries', 'Individual loan agreement with deed of assignment', 'Masterlist of beneficiaries',
      'Development Permit', 'Building Permit']]]),
  list('CBIA-7', 'Checklist 7: CBIA substitution of retention money', [
    ['From the contractor', ['Request letter for the substitution of the retention money for each progress billing', "Contractor's affidavit with documentary stamp",
      'Substitution: irrevocable standby letter of credit from a commercial bank, bank guarantee, or surety bond callable on demand']],
    ['From NHA', [...BILLING_NHA, 'Copies of the previously paid disbursement vouchers', 'Project profile', 'CPES rating (must be Satisfactory), if applicable']]]),
];

const byId = id => CHECKLISTS.find(x => x.id === id);
const pick = (...ids) => ids.map(byId);

/**
 * The checklists that fit developer request `r` (a DeveloperRequest), and which of them to show first: a time
 * extension's by the reason in its details, a billing's by what it bills.
 */
export function checklistsFor(r) {
  const why = (r.details || '').toLowerCase();
  switch (r.requestType) {
    case 'Work Suspension Order': return { lists: pick('G-1'), first: 'G-1' };
    case 'Continuance of Work Suspension Order': return { lists: pick('G-2'), first: 'G-2' };
    case 'Work Resumption Order': return { lists: pick('G-3'), first: 'G-3' };
    case 'Time Extension': return { lists: pick('G-4', 'G-5', 'G-6', 'G-8'),
      first: /rain|weather|typhoon|unworkable|inclement/.test(why) ? 'G-4' : /force majeure|earthquake|calamit/.test(why) ? 'G-5' : /suspen|wso/.test(why) ? 'G-6' : 'G-4' };
    case 'Variation Order': return { lists: pick('G-7', 'G-8'), first: /time extension|cte/.test(why) ? 'G-8' : 'G-7' };
    case 'Request for billing': return { lists: CHECKLISTS.filter(x => x.id.startsWith('CBIA')),
      first: { 'Land acquisition': 'CBIA-1', 'Land development': 'CBIA-3' }[r.billingType] || (/final/.test(why) ? 'CBIA-6' : /retention/.test(why) ? 'CBIA-7' : 'CBIA-4') };
    default: return { lists: [], first: '' };
  }
}

/** Every item of checklist `c` as [key, group, text], its key stable for the ticks kept per request. */
export const itemsOf = c => [...c.groups, ...(c.extra ? c.extra[1].map(g => ({ name: `G-9 · ${g.name}`, items: g.items })) : [])]
  .flatMap(g => g.items.map((t, i) => [`${c.id}|${g.name}|${i}`, g.name, t]));
