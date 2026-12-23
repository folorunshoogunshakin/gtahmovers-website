// GTAH Movers: settings for the final quote and accept flow.
// Source: GTAH Movers Plan and CRM Blueprint v2, section 7.5 (quote governance),
// section 5 (Quote data model) and section 13 (follow up cadence).
//
// Lines marked ASSUMPTION are choices the blueprint does not make. Owner to confirm.

export const QUOTE_CONFIG = {
  business: {
    name: "GTAH Movers",
    tagline: "Quoted properly. Moved properly.",
    phones: ["(613) 770-1748", "(647) 544-8571"],
    email: "buz@gtahmovers.ca",
    site: "https://gtahmovers.ca",
    hours: "8:30 am to 5:30 pm, every day",
  },

  // 7.5: deposit of 10 percent to hold a date, 15 percent from May through September.
  deposit: { pct: 0.1, peakPct: 0.15, peakMonths: [5, 6, 7, 8, 9], refundableUntilHours: 72 },

  // 7.5: hourly quotes are non binding but capped at the high estimate plus 10 percent.
  notToExceedFactor: 1.1,

  // ASSUMPTION: how many days a new quote stays open if you do not set a date.
  defaultValidDays: 7,

  // Appendix B step 12.
  hstRate: 0.13,

  // ASSUMPTION: shown as the default list of inclusions. Editable per quote.
  defaultInclusions: [
    "Professional, WSIB registered moving crew",
    "Truck sized for your move",
    "Moving blankets and pads for furniture",
    "Dollies, straps, hand trucks and basic furniture tools",
    "Careful loading, transport and placement room by room",
  ],

  // The wording the customer agrees to. Bump `version` whenever it changes: it is
  // stored with every acceptance so you can always show what was agreed.
  // DRAFT: have this reviewed by your lawyer and insurance broker before first use.
  terms: {
    version: "2026-12-23-draft-2",
    acceptanceText:
      "I have read this quote and the terms on this page, and I accept it for everyone moving.",
    inventoryConfirmText:
      "The inventory I listed is complete to the best of my knowledge. I understand items that are not listed may change the price.",
    points: [
      { title: "What you are accepting", body: "The price and scope on this page. Accepting does not hold your date by itself. Your date and crew are held once the deposit is received." },
      { title: "Deposit", body: "A deposit holds your date. It is shown on this page and is credited against your final total. It is refundable until {refundHours} hours before your move start time." },
      { title: "Balance", body: "The balance is due before the truck is unloaded, by card or Interac e-Transfer, taken by your crew lead." },
      { title: "Flat price quotes", body: "A flat price is binding for the inventory, access and services listed. If any of these materially change on the day, your crew lead will explain the difference and agree it with you before extra work begins." },
      { title: "Hourly estimate quotes", body: "An hourly estimate is not a fixed price. You are charged for actual time, and the total will not exceed the not-to-exceed figure shown on this page unless you ask us to add work." },
      { title: "Extras", body: "Anything that could change the price, such as stairs, long carries and heavy items, is listed on this page before your move. Items not listed are not charged without your agreement on the day." },
      { title: "Your inventory and valuables", body: "Your quote is based on the inventory you list on this page. Please list everything that is moving, and any valuable, fragile or irreplaceable item, with its approximate value. Items that are not listed may change the price or may not fit on the truck, and we will explain this with you before the day. Cash, jewellery, important documents and similar irreplaceable items are best carried by you." },
      { title: "Insurance", body: "Certificates of insurance, including building requirements for condos and managed properties, are available on request. Tell us your building's requirements as early as you can." },
      { title: "Changes and questions", body: "Need to change anything? Use the request form on this page or call us. We reply within business hours." },
    ],
  },
};

export const MIN_LINE_CENTS = -5_000_000;
export const MAX_LINE_CENTS = 5_000_000; // $50,000 per unit price, sanity limit
