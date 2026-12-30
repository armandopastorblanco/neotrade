export const SECTORS = [
  "technology",
  "communication",
  "finance",
  "health",
  "discretionary",
  "staples",
  "industrials",
  "energy",
  "utilities",
  "materials",
  "realEstate",
] as const;
export type Sector = (typeof SECTORS)[number];

/** Finnhub's industries and Yahoo's sectors, gathered into the eleven usual sectors. */
const INDUSTRIES: Record<Sector, RegExp> = {
  communication:
    /^(media|communication services|telecommunication|entertainment|interactive media)/i,
  technology: /^(technology|semiconductor|communications|software|electronic)/i,
  finance: /bank|insurance|financ|capital markets/i,
  health: /health|biotech|pharma|life sciences/i,
  realEstate: /real estate|reit/i,
  utilities: /utilit/i,
  energy: /^(energy|oil)/i,
  materials: /chemical|metal|mining|packaging|paper|construction materials|basic materials/i,
  staples:
    /beverage|food|tobacco|^consumer products|household|personal products|consumer defensive/i,
  discretionary:
    /auto|retail|hotel|leisure|textile|luxury|distributor|diversified consumer|consumer cyclical/i,
  industrials:
    /aerospace|airline|building|construction|electrical|industrial|logistic|machinery|marine|professional|commercial|road|rail|trading|transport/i,
};

export function sectorOf(industry: string | null | undefined): Sector | null {
  if (!industry) return null;
  const found = Object.entries(INDUSTRIES).find(([, pattern]) => pattern.test(industry));
  return found ? (found[0] as Sector) : null;
}
