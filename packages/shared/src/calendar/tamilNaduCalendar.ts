export interface GovernmentHoliday {
  date: string; // YYYY-MM-DD
  name: string;
  note?: string;
}

export interface MuhurthamDate {
  date: string; // YYYY-MM-DD
  tamilMonth: string;
  paksha: 'Valarpirai' | 'Theipirai';
}

/**
 * Official Tamil Nadu Government Public Holidays (2026 & 2027)
 * Sources: TN G.O.(Ms.) No. 708 (2026) and TN G.O.(Ms.) No. 613 (2027)
 */
export const TAMIL_NADU_GOVT_HOLIDAYS: GovernmentHoliday[] = [
  // 2026 Official Tamil Nadu Public Holidays
  { date: '2026-01-01', name: "New Year's Day" },
  { date: '2026-01-15', name: 'Pongal' },
  { date: '2026-01-16', name: 'Thiruvalluvar Day' },
  { date: '2026-01-17', name: 'Uzhavar Thirunal' },
  { date: '2026-01-26', name: 'Republic Day' },
  { date: '2026-02-01', name: 'Thai Poosam' },
  { date: '2026-03-19', name: "Telugu New Year's Day" },
  { date: '2026-03-21', name: 'Ramzan (Id-ul-Fitr)' },
  { date: '2026-03-31', name: 'Mahaveer Jayanthi' },
  { date: '2026-04-01', name: 'Annual Closing of Bank Accounts', note: 'Banks Only' },
  { date: '2026-04-03', name: 'Good Friday' },
  { date: '2026-04-14', name: "Tamil New Year's Day / Dr. B.R. Ambedkar's Birthday" },
  { date: '2026-05-01', name: 'May Day' },
  { date: '2026-05-28', name: 'Bakrid (Id-ul-Azha)' },
  { date: '2026-06-26', name: 'Muharram' },
  { date: '2026-08-15', name: 'Independence Day' },
  { date: '2026-08-26', name: 'Milad-un-Nabi' },
  { date: '2026-09-04', name: 'Krishna Jayanthi' },
  { date: '2026-09-14', name: 'Vinayakar Chathurthi' },
  { date: '2026-10-02', name: 'Gandhi Jayanthi' },
  { date: '2026-10-19', name: 'Ayutha Pooja' },
  { date: '2026-10-20', name: 'Vijaya Dasami' },
  { date: '2026-11-08', name: 'Deepavali' },
  { date: '2026-12-25', name: 'Christmas' },

  // 2027 Official Tamil Nadu Public Holidays
  { date: '2027-01-01', name: "New Year's Day" },
  { date: '2027-01-15', name: 'Pongal' },
  { date: '2027-01-16', name: 'Thiruvalluvar Day' },
  { date: '2027-01-17', name: 'Uzhavar Thirunal' },
  { date: '2027-01-22', name: 'Thai Poosam' },
  { date: '2027-01-26', name: 'Republic Day' },
  { date: '2027-03-10', name: 'Ramzan (Idul Fitr)' },
  { date: '2027-03-26', name: 'Good Friday' },
  { date: '2027-04-01', name: 'Annual Closing of Bank Accounts', note: 'Banks Only' },
  { date: '2027-04-07', name: "Telugu New Year's Day" },
  { date: '2027-04-14', name: "Tamil New Year's Day / Dr. B.R. Ambedkar's Birthday" },
  { date: '2027-04-19', name: 'Mahaveer Jayanthi' },
  { date: '2027-05-01', name: 'May Day' },
  { date: '2027-05-17', name: 'Bakrid (Idul Azha)' },
  { date: '2027-06-15', name: 'Muharram' },
  { date: '2027-08-15', name: 'Independence Day / Milad-un-Nabi' },
  { date: '2027-08-25', name: 'Krishna Jayanthi' },
  { date: '2027-09-04', name: 'Vinayakar Chathurthi' },
  { date: '2027-10-02', name: 'Gandhi Jayanthi' },
  { date: '2027-10-08', name: 'Ayudha Pooja' },
  { date: '2027-10-09', name: 'Vijaya Dasami' },
  { date: '2027-10-28', name: 'Deepavali' },
  { date: '2027-12-25', name: 'Christmas' }
];

/**
 * Tamil Panchangam Subha Muhurtham Dates (2026 & 2027)
 */
export const TAMIL_MUHURTHAM_DATES: MuhurthamDate[] = [
  // 2026 Subha Muhurtham Dates
  { date: '2026-01-14', tamilMonth: 'Thai', paksha: 'Valarpirai' },
  { date: '2026-02-01', tamilMonth: 'Thai', paksha: 'Valarpirai' },
  { date: '2026-02-12', tamilMonth: 'Thai', paksha: 'Theipirai' },
  { date: '2026-02-13', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-02-15', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-02-16', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-02-18', tamilMonth: 'Masi', paksha: 'Valarpirai' },
  { date: '2026-02-19', tamilMonth: 'Masi', paksha: 'Valarpirai' },
  { date: '2026-02-25', tamilMonth: 'Masi', paksha: 'Valarpirai' },
  { date: '2026-03-02', tamilMonth: 'Masi', paksha: 'Valarpirai' },
  { date: '2026-03-03', tamilMonth: 'Masi', paksha: 'Valarpirai' },
  { date: '2026-03-04', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-03-05', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-03-06', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-03-09', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-03-10', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-03-11', tamilMonth: 'Masi', paksha: 'Theipirai' },
  { date: '2026-04-20', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-04-21', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-04-22', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-04-23', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-04-24', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-04-26', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-04-27', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-05-01', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2026-05-02', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-05-03', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-05-04', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-05-05', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-05-06', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-05-07', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-05-08', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-05-09', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2026-06-04', tamilMonth: 'Vaikasi', paksha: 'Theipirai' },
  { date: '2026-06-07', tamilMonth: 'Vaikasi', paksha: 'Theipirai' },
  { date: '2026-06-17', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2026-06-18', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2026-06-24', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2026-06-25', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2026-07-02', tamilMonth: 'Aani', paksha: 'Theipirai' },
  { date: '2026-07-05', tamilMonth: 'Aani', paksha: 'Theipirai' },
  { date: '2026-07-12', tamilMonth: 'Aani', paksha: 'Theipirai' },
  { date: '2026-08-28', tamilMonth: 'Avani', paksha: 'Valarpirai' },
  { date: '2026-08-31', tamilMonth: 'Avani', paksha: 'Theipirai' },
  { date: '2026-09-13', tamilMonth: 'Avani', paksha: 'Valarpirai' },
  { date: '2026-10-25', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2026-10-30', tamilMonth: 'Aippasi', paksha: 'Theipirai' },
  { date: '2026-11-01', tamilMonth: 'Aippasi', paksha: 'Theipirai' },
  { date: '2026-11-11', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2026-11-15', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2026-11-16', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2026-11-18', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },
  { date: '2026-11-20', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },
  { date: '2026-11-26', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2026-11-28', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2026-11-29', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2026-12-03', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2026-12-04', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2026-12-06', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2026-12-10', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },
  { date: '2026-12-13', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },
  { date: '2026-12-14', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },

  // 2027 Subha Muhurtham Dates
  { date: '2027-01-20', tamilMonth: 'Thai', paksha: 'Valarpirai' },
  { date: '2027-01-28', tamilMonth: 'Thai', paksha: 'Theipirai' },
  { date: '2027-02-01', tamilMonth: 'Thai', paksha: 'Theipirai' },
  { date: '2027-02-05', tamilMonth: 'Thai', paksha: 'Theipirai' },
  { date: '2027-02-08', tamilMonth: 'Thai', paksha: 'Valarpirai' },
  { date: '2027-02-10', tamilMonth: 'Thai', paksha: 'Valarpirai' },
  { date: '2027-02-11', tamilMonth: 'Thai', paksha: 'Valarpirai' },
  { date: '2027-02-18', tamilMonth: 'Maasi', paksha: 'Valarpirai' },
  { date: '2027-02-25', tamilMonth: 'Maasi', paksha: 'Theipirai' },
  { date: '2027-02-26', tamilMonth: 'Maasi', paksha: 'Theipirai' },
  { date: '2027-03-04', tamilMonth: 'Maasi', paksha: 'Theipirai' },
  { date: '2027-03-10', tamilMonth: 'Maasi', paksha: 'Valarpirai' },
  { date: '2027-03-11', tamilMonth: 'Maasi', paksha: 'Valarpirai' },
  { date: '2027-03-17', tamilMonth: 'Panguni', paksha: 'Valarpirai' },
  { date: '2027-03-18', tamilMonth: 'Panguni', paksha: 'Valarpirai' },
  { date: '2027-03-22', tamilMonth: 'Panguni Uthiram', paksha: 'Valarpirai' },
  { date: '2027-03-24', tamilMonth: 'Panguni', paksha: 'Theipirai' },
  { date: '2027-03-25', tamilMonth: 'Panguni', paksha: 'Theipirai' },
  { date: '2027-04-01', tamilMonth: 'Panguni', paksha: 'Theipirai' },
  { date: '2027-04-04', tamilMonth: 'Panguni', paksha: 'Theipirai' },
  { date: '2027-04-11', tamilMonth: 'Panguni', paksha: 'Valarpirai' },
  { date: '2027-04-12', tamilMonth: 'Panguni', paksha: 'Valarpirai' },
  { date: '2027-04-18', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2027-04-23', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2027-04-26', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2027-05-03', tamilMonth: 'Chithirai', paksha: 'Theipirai' },
  { date: '2027-05-09', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2027-05-12', tamilMonth: 'Chithirai', paksha: 'Valarpirai' },
  { date: '2027-05-16', tamilMonth: 'Vaikasi', paksha: 'Valarpirai' },
  { date: '2027-05-17', tamilMonth: 'Vaikasi', paksha: 'Valarpirai' },
  { date: '2027-05-19', tamilMonth: 'Vaikasi', paksha: 'Valarpirai' },
  { date: '2027-05-23', tamilMonth: 'Vaikasi', paksha: 'Theipirai' },
  { date: '2027-05-26', tamilMonth: 'Vaikasi', paksha: 'Theipirai' },
  { date: '2027-05-27', tamilMonth: 'Vaikasi', paksha: 'Theipirai' },
  { date: '2027-06-07', tamilMonth: 'Vaikasi', paksha: 'Valarpirai' },
  { date: '2027-06-10', tamilMonth: 'Vaikasi', paksha: 'Valarpirai' },
  { date: '2027-06-13', tamilMonth: 'Vaikasi', paksha: 'Valarpirai' },
  { date: '2027-06-17', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2027-06-24', tamilMonth: 'Aani', paksha: 'Theipirai' },
  { date: '2027-06-25', tamilMonth: 'Aani', paksha: 'Theipirai' },
  { date: '2027-07-05', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2027-07-09', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2027-07-14', tamilMonth: 'Aani', paksha: 'Valarpirai' },
  { date: '2027-08-20', tamilMonth: 'Aavani', paksha: 'Theipirai' },
  { date: '2027-08-29', tamilMonth: 'Aavani', paksha: 'Theipirai' },
  { date: '2027-09-03', tamilMonth: 'Aavani', paksha: 'Valarpirai' },
  { date: '2027-09-05', tamilMonth: 'Aavani', paksha: 'Valarpirai' },
  { date: '2027-09-12', tamilMonth: 'Aavani', paksha: 'Valarpirai' },
  { date: '2027-09-13', tamilMonth: 'Aavani', paksha: 'Valarpirai' },
  { date: '2027-09-17', tamilMonth: 'Aavani', paksha: 'Theipirai' },
  { date: '2027-10-20', tamilMonth: 'Aippasi', paksha: 'Theipirai' },
  { date: '2027-10-22', tamilMonth: 'Aippasi', paksha: 'Theipirai' },
  { date: '2027-10-27', tamilMonth: 'Aippasi', paksha: 'Theipirai' },
  { date: '2027-10-28', tamilMonth: 'Aippasi', paksha: 'Theipirai' },
  { date: '2027-11-01', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2027-11-05', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2027-11-10', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2027-11-11', tamilMonth: 'Aippasi', paksha: 'Valarpirai' },
  { date: '2027-11-18', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2027-11-25', tamilMonth: 'Karthigai', paksha: 'Theipirai' },
  { date: '2027-12-02', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },
  { date: '2027-12-08', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },
  { date: '2027-12-09', tamilMonth: 'Karthigai', paksha: 'Valarpirai' },
  { date: '2027-12-16', tamilMonth: 'Karthigai', paksha: 'Theipirai' }
];

const HOLIDAY_MAP = new Map<string, GovernmentHoliday>(
  TAMIL_NADU_GOVT_HOLIDAYS.map((h) => [h.date, h])
);

const MUHURTHAM_MAP = new Map<string, MuhurthamDate>(
  TAMIL_MUHURTHAM_DATES.map((m) => [m.date, m])
);

export function getHolidayForDate(dateStr: string): GovernmentHoliday | null {
  return HOLIDAY_MAP.get(dateStr) || null;
}

export function getMuhurthamForDate(dateStr: string): MuhurthamDate | null {
  return MUHURTHAM_MAP.get(dateStr) || null;
}

export function getHolidaysInMonth(year: number, monthZeroBased: number): GovernmentHoliday[] {
  const prefix = `${year}-${String(monthZeroBased + 1).padStart(2, '0')}-`;
  return TAMIL_NADU_GOVT_HOLIDAYS.filter((h) => h.date.startsWith(prefix));
}

export function getMuhurthamsInMonth(year: number, monthZeroBased: number): MuhurthamDate[] {
  const prefix = `${year}-${String(monthZeroBased + 1).padStart(2, '0')}-`;
  return TAMIL_MUHURTHAM_DATES.filter((m) => m.date.startsWith(prefix));
}
