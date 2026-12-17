export const fixture = {
  customers: [{ id: "1", authorized: "Örnek Yetkili", company: "Örnek Teknik", types: ["corporate"],
    created_at: "2026-10-10 10:00:00", is_active: true }],
  offers: [
    { id: "11", no: "TEST-019", customer_id: "1", status_id: "19", source_id: 1, segment_id: 0, created_at: "2026-11-30 16:00:00", is_active: true },
    { id: "12", no: "TEST-020", customer_id: "99", status_id: "20", source_id: 1, segment_id: 2, created_at: "2026-11-30 09:00:00", is_active: true },
  ],
  lines: [
    { id: "21", offer_no: "TEST-019", product: "Kurulum", amount: "2", price: "100", profitability: "25", created_at: "2026-11-15 16:00:00", is_active: true },
    { id: "22", offer_no: "TEST-020", product: "Adaptör", amount: "3", price: "50", profitability: "10", created_at: "2026-11-30 09:00:00", is_active: true },
    { id: "23", offer_no: "MISSING", product: "Eşleşmeyen kalem", amount: "1", price: "10", profitability: "2", created_at: "2026-11-30 09:00:00", is_active: false },
  ],
  resources: { "1": "Telefon", "2": "Donanım" },
};

export const delta = {
  customers: [],
  offers: [{ ...fixture.offers[1], note: "Son fark aktarımı" }],
  lines: [{ ...fixture.lines[1], amount: "4" }],
  resources: {},
};

export const basis = { currency: "USD", taxRate: 20 };
export const period = { from: "2026-11-01", through: "2026-11-30" };
