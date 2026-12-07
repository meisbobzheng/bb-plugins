export const HELP = {
  name: { title: "Company name", text: "Use the name on your grant notice. It's only a label." },
  round: { title: "Last round", text: "Your latest priced round. Carta → Portfolio → company shows it, and so do funding announcements." },
  preferred: { title: "Preferred price", text: "What investors paid per share in the last round. It's on Carta's company page or in the round's announcement." },
  roundDate: { title: "Round date", text: "When the last round closed. The month is close enough." },
  fullyDiluted: { title: "Fully diluted shares", text: "Every share if all options and preferred converted. Ask HR, check your offer letter, or estimate it from valuation ÷ price." },
  fmv: { title: "Where to find it", text: "Carta → Portfolio → company → 'FMV' (top right) or your latest option grant notice. Ask HR for the current 409A." },
  series: { title: "Preferred series", text: "Each round's share count and original issue price, from the company's certificate of incorporation or a cap table summary. Most rounds are 1x non-participating." },
  grantDate: { title: "Grant date", text: "The 'Date of Grant' on your notice, or 'Issue date' on Carta's grant page." },
  shares: { title: "Shares", text: "'Total Number of Shares' on the notice, or 'Quantity' on Carta." },
  strike: { title: "Strike price", text: "'Exercise Price Per Share' on the notice. It matches the 409A on the grant date." },
  vestStart: { title: "Vesting start", text: "'Vesting Commencement Date' on the notice, often your start date. Carta's vesting schedule shows the first vest; the start is one cliff earlier." },
  schedule: { title: "Vesting schedule", text: "Usually '1/4 on the first anniversary, then 1/48 monthly': 48 months with a 12-month cliff." },
  expiration: { title: "Expiration", text: "'Expiration Date' on the notice, usually 10 years after the grant." },
  window: { title: "Post-termination window", text: "How long you can exercise after leaving. 90 days unless your plan or offer letter extends it." },
  lotFmv: { title: "FMV on the exercise date", text: "Box 4 of the Form 3921 for that exercise, or the 409A in effect that day." },
  election83b: { title: "83(b) election", text: "The date on the IRS-stamped copy of your 83(b) letter. Only needed for early exercises." },
  wages: { title: "Wages", text: "Your expected W-2 wages this year, without equity income. Used for marginal tax rates." },
  otherIncome: { title: "Other income", text: "Interest, dividends, a spouse's income if filing jointly, and other ordinary income." },
  amtCredit: { title: "AMT credit carryforward", text: "Line 26 of last year's Form 8801. Leave 0 if you've never paid AMT." },
} as const;

export type HelpKey = keyof typeof HELP;
