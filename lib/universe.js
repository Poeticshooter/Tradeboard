'use strict';
/**
 * Liquid NSE universe for educational screening.
 * Symbols are Yahoo Finance tickers (.NS suffix). This is a curated,
 * approximate Nifty 50 + popular Next-50 list — not an official index
 * constituent list, and it will drift over time as indices change.
 */
const S = (symbol, name, sector) => ({ symbol: `${symbol}.NS`, name, sector });

const UNIVERSE = [
  // Banking
  S('HDFCBANK', 'HDFC Bank', 'Banking'),
  S('ICICIBANK', 'ICICI Bank', 'Banking'),
  S('SBIN', 'State Bank of India', 'Banking'),
  S('KOTAKBANK', 'Kotak Mahindra Bank', 'Banking'),
  S('AXISBANK', 'Axis Bank', 'Banking'),
  S('INDUSINDBK', 'IndusInd Bank', 'Banking'),
  S('BANKBARODA', 'Bank of Baroda', 'Banking'),
  S('PNB', 'Punjab National Bank', 'Banking'),
  S('CANBK', 'Canara Bank', 'Banking'),
  S('IDFCFIRSTB', 'IDFC First Bank', 'Banking'),
  S('FEDERALBNK', 'Federal Bank', 'Banking'),
  // Finance (NBFC / insurance / exchanges)
  S('BAJFINANCE', 'Bajaj Finance', 'Finance'),
  S('BAJAJFINSV', 'Bajaj Finserv', 'Finance'),
  S('SHRIRAMFIN', 'Shriram Finance', 'Finance'),
  S('CHOLAFIN', 'Cholamandalam Investment', 'Finance'),
  S('MUTHOOTFIN', 'Muthoot Finance', 'Finance'),
  S('SBILIFE', 'SBI Life Insurance', 'Finance'),
  S('HDFCLIFE', 'HDFC Life Insurance', 'Finance'),
  S('PFC', 'Power Finance Corporation', 'Finance'),
  S('RECLTD', 'REC Ltd', 'Finance'),
  S('IRFC', 'Indian Railway Finance Corp', 'Finance'),
  S('JIOFIN', 'Jio Financial Services', 'Finance'),
  S('BSE', 'BSE Ltd', 'Finance'),
  // IT
  S('TCS', 'Tata Consultancy Services', 'IT'),
  S('INFY', 'Infosys', 'IT'),
  S('HCLTECH', 'HCL Technologies', 'IT'),
  S('WIPRO', 'Wipro', 'IT'),
  S('TECHM', 'Tech Mahindra', 'IT'),
  S('MPHASIS', 'Mphasis', 'IT'),
  S('PERSISTENT', 'Persistent Systems', 'IT'),
  S('COFORGE', 'Coforge', 'IT'),
  // Energy & Power
  S('RELIANCE', 'Reliance Industries', 'Energy'),
  S('ONGC', 'Oil & Natural Gas Corp', 'Energy'),
  S('NTPC', 'NTPC', 'Energy'),
  S('POWERGRID', 'Power Grid Corporation', 'Energy'),
  S('COALINDIA', 'Coal India', 'Energy'),
  S('BPCL', 'Bharat Petroleum', 'Energy'),
  S('IOC', 'Indian Oil Corporation', 'Energy'),
  S('TATAPOWER', 'Tata Power', 'Energy'),
  S('ADANIGREEN', 'Adani Green Energy', 'Energy'),
  S('ADANIPOWER', 'Adani Power', 'Energy'),
  S('NHPC', 'NHPC', 'Energy'),
  // Auto
  S('MARUTI', 'Maruti Suzuki', 'Auto'),
  S('M&M', 'Mahindra & Mahindra', 'Auto'),
  S('BAJAJ-AUTO', 'Bajaj Auto', 'Auto'),
  S('EICHERMOT', 'Eicher Motors', 'Auto'),
  S('HEROMOTOCO', 'Hero MotoCorp', 'Auto'),
  S('TVSMOTOR', 'TVS Motor', 'Auto'),
  S('ASHOKLEY', 'Ashok Leyland', 'Auto'),
  S('TMPV', 'Tata Motors Passenger Vehicles', 'Auto'),
  // Pharma & Healthcare
  S('SUNPHARMA', 'Sun Pharmaceutical', 'Pharma'),
  S('DRREDDY', "Dr Reddy's Laboratories", 'Pharma'),
  S('CIPLA', 'Cipla', 'Pharma'),
  S('DIVISLAB', "Divi's Laboratories", 'Pharma'),
  S('APOLLOHOSP', 'Apollo Hospitals', 'Pharma'),
  S('MAXHEALTH', 'Max Healthcare', 'Pharma'),
  S('LUPIN', 'Lupin', 'Pharma'),
  S('TORNTPHARM', 'Torrent Pharmaceuticals', 'Pharma'),
  S('ZYDUSLIFE', 'Zydus Lifesciences', 'Pharma'),
  // FMCG
  S('HINDUNILVR', 'Hindustan Unilever', 'FMCG'),
  S('ITC', 'ITC', 'FMCG'),
  S('NESTLEIND', 'Nestle India', 'FMCG'),
  S('BRITANNIA', 'Britannia Industries', 'FMCG'),
  S('TATACONSUM', 'Tata Consumer Products', 'FMCG'),
  S('DABUR', 'Dabur India', 'FMCG'),
  S('MARICO', 'Marico', 'FMCG'),
  S('VBL', 'Varun Beverages', 'FMCG'),
  // Metals & Mining
  S('TATASTEEL', 'Tata Steel', 'Metals'),
  S('JSWSTEEL', 'JSW Steel', 'Metals'),
  S('HINDALCO', 'Hindalco Industries', 'Metals'),
  S('VEDL', 'Vedanta', 'Metals'),
  S('JINDALSTEL', 'Jindal Steel', 'Metals'),
  S('NMDC', 'NMDC', 'Metals'),
  S('SAIL', 'Steel Authority of India', 'Metals'),
  // Infra, Capital Goods & Defence
  S('LT', 'Larsen & Toubro', 'Infra'),
  S('ULTRACEMCO', 'UltraTech Cement', 'Infra'),
  S('GRASIM', 'Grasim Industries', 'Infra'),
  S('ADANIENT', 'Adani Enterprises', 'Infra'),
  S('ADANIPORTS', 'Adani Ports & SEZ', 'Infra'),
  S('SIEMENS', 'Siemens India', 'Infra'),
  S('ABB', 'ABB India', 'Infra'),
  S('BHEL', 'Bharat Heavy Electricals', 'Infra'),
  S('HAL', 'Hindustan Aeronautics', 'Infra'),
  S('BEL', 'Bharat Electronics', 'Infra'),
  S('RVNL', 'Rail Vikas Nigam', 'Infra'),
  S('IRCTC', 'Indian Railway Catering & Tourism', 'Infra'),
  // Realty
  S('DLF', 'DLF', 'Realty'),
  S('GODREJPROP', 'Godrej Properties', 'Realty'),
  S('OBEROIRLTY', 'Oberoi Realty', 'Realty'),
  S('PRESTIGE', 'Prestige Estates', 'Realty'),
  S('LODHA', 'Macrotech Developers (Lodha)', 'Realty'),
  // Telecom
  S('BHARTIARTL', 'Bharti Airtel', 'Telecom'),
  S('IDEA', 'Vodafone Idea', 'Telecom'),
  S('INDUSTOWER', 'Indus Towers', 'Telecom'),
  // Consumer / Internet / Travel
  S('TITAN', 'Titan Company', 'Consumer'),
  S('ASIANPAINT', 'Asian Paints', 'Consumer'),
  S('TRENT', 'Trent', 'Consumer'),
  S('DMART', 'Avenue Supermarts (DMart)', 'Consumer'),
  S('ETERNAL', 'Eternal (Zomato)', 'Consumer'),
  S('PAYTM', 'One97 Communications (Paytm)', 'Consumer'),
  S('NYKAA', 'FSN E-Commerce (Nykaa)', 'Consumer'),
  S('POLICYBZR', 'PB Fintech (Policybazaar)', 'Consumer'),
  S('INDIGO', 'InterGlobe Aviation (IndiGo)', 'Consumer'),
  S('SWIGGY', 'Swiggy', 'Consumer'),
];

const INDICES = [
  { symbol: '^NSEI', name: 'Nifty 50', key: 'NIFTY' },
  { symbol: '^BSESN', name: 'Sensex', key: 'SENSEX' },
  { symbol: '^NSEBANK', name: 'Bank Nifty', key: 'BANKNIFTY' },
  // Verified live on Yahoo chart endpoint 2026-12-26 (^CNXFIN returns a
  // single candle with no history, so FINNIFTY uses NIFTY_FIN_SERVICE.NS);
  // if a symbol ever
  // stops resolving, handlers mark it unavailable rather than faking it.
  { symbol: 'NIFTY_FIN_SERVICE.NS', name: 'Fin Nifty (Nifty Financial Services)', key: 'FINNIFTY' },
  { symbol: '^NSMIDCP', name: 'Midcap Nifty (Nifty Midcap Select)', key: 'MIDCPNIFTY' },
];

/**
 * F&O-eligible symbols (approximate, best-effort). NSE revises the F&O
 * list and lot sizes periodically — verify against the exchange before
 * relying on membership or lotSize. lotSize is filled from lib/fno.js
 * LOT_SIZES where bundled, otherwise null.
 */
const FNO_EXTRA = [
  S('ABCAPITAL', 'Aditya Birla Capital', 'Finance'),
  S('ACC', 'ACC', 'Infra'),
  S('ALKEM', 'Alkem Laboratories', 'Pharma'),
  S('AMBUJACEM', 'Ambuja Cements', 'Infra'),
  S('ANGELONE', 'Angel One', 'Finance'),
  S('APLAPOLLO', 'APL Apollo Tubes', 'Metals'),
  S('ATGL', 'Adani Total Gas', 'Energy'),
  S('AUBANK', 'AU Small Finance Bank', 'Banking'),
  S('BALKRISHNA', 'Balkrishna Industries', 'Auto'),
  S('BANDHANBNK', 'Bandhan Bank', 'Banking'),
  S('BHARATFORG', 'Bharat Forge', 'Auto'),
  S('BIOCON', 'Biocon', 'Pharma'),
  S('BOSCHLTD', 'Bosch', 'Auto'),
  S('CANFINHOME', 'Can Fin Homes', 'Finance'),
  S('CDSL', 'Central Depository Services', 'Finance'),
  S('CGPOWER', 'CG Power & Industrial Solutions', 'Infra'),
  S('COLPAL', 'Colgate-Palmolive India', 'FMCG'),
  S('CUMMINSIND', 'Cummins India', 'Infra'),
  S('DEEPAKNTR', 'Deepak Nitrite', 'Chemicals'),
  S('DELHIVERY', 'Delhivery', 'Infra'),
  S('DIXON', 'Dixon Technologies', 'Consumer'),
  S('EXIDEIND', 'Exide Industries', 'Auto'),
  S('GLENMARK', 'Glenmark Pharmaceuticals', 'Pharma'),
  S('GMRAIRPORT', 'GMR Airports', 'Infra'),
  S('GODREJCP', 'Godrej Consumer Products', 'FMCG'),
  S('HAVELLS', 'Havells India', 'Consumer'),
  S('HINDCOPPER', 'Hindustan Copper', 'Metals'),
  S('HINDPETRO', 'Hindustan Petroleum', 'Energy'),
  S('HUDCO', 'Housing & Urban Development Corp', 'Finance'),
  S('ICICIGI', 'ICICI Lombard General Insurance', 'Finance'),
  S('ICICIPRULI', 'ICICI Prudential Life', 'Finance'),
  S('IEX', 'Indian Energy Exchange', 'Energy'),
  S('IGL', 'Indraprastha Gas', 'Energy'),
  S('INDIAMART', 'IndiaMART InterMESH', 'Consumer'),
  S('INDIANB', 'Indian Bank', 'Banking'),
  S('INDHOTEL', 'Indian Hotels Company', 'Consumer'),
  S('JUBLFOOD', "Jubilant FoodWorks", 'Consumer'),
  S('KPITTECH', 'KPIT Technologies', 'IT'),
  S('LICHSGFIN', 'LIC Housing Finance', 'Finance'),
  S('M&MFIN', 'Mahindra & Mahindra Financial', 'Finance'),
  S('MANAPPURAM', 'Manappuram Finance', 'Finance'),
  S('MCX', 'Multi Commodity Exchange', 'Finance'),
  S('MFSL', 'Max Financial Services', 'Finance'),
  S('MOTHERSON', 'Samvardhana Motherson', 'Auto'),
  S('MRF', 'MRF', 'Auto'),
  S('NATIONALUM', 'National Aluminium', 'Metals'),
  S('NAUKRI', 'Info Edge (Naukri)', 'Consumer'),
  S('NAVINFLUOR', 'Navin Fluorine International', 'Chemicals'),
  S('OFSS', 'Oracle Financial Services Software', 'IT'),
  S('OIL', 'Oil India', 'Energy'),
  S('PEL', 'Piramal Enterprises', 'Finance'),
  S('PETRONET', 'Petronet LNG', 'Energy'),
  S('PIIND', 'PI Industries', 'Chemicals'),
  S('POLYCAB', 'Polycab India', 'Infra'),
  S('POONAWALLA', 'Poonawalla Fincorp', 'Finance'),
  S('RBLBANK', 'RBL Bank', 'Banking'),
  S('SBICARD', 'SBI Cards & Payment Services', 'Finance'),
  S('SHREECEM', 'Shree Cement', 'Infra'),
  S('SJVN', 'SJVN', 'Energy'),
  S('SRF', 'SRF', 'Chemicals'),
  S('SYNGENE', 'Syngene International', 'Pharma'),
  S('TATACHEM', 'Tata Chemicals', 'Chemicals'),
  S('TATACOMM', 'Tata Communications', 'Telecom'),
  S('TATAELXSI', 'Tata Elxsi', 'IT'),
  S('TATATECH', 'Tata Technologies', 'IT'),
  S('TORNTPOWER', 'Torrent Power', 'Energy'),
  S('UBL', 'United Breweries', 'FMCG'),
  S('UNIONBANK', 'Union Bank of India', 'Banking'),
  S('UPL', 'UPL', 'Chemicals'),
  S('VOLTAS', 'Voltas', 'Consumer'),
  S('YESBANK', 'Yes Bank', 'Banking'),
];

function buildFnoSymbols(lotSizes = {}) {
  const seen = new Set();
  const out = [];
  for (const entry of [...UNIVERSE, ...FNO_EXTRA]) {
    if (seen.has(entry.symbol)) continue;
    seen.add(entry.symbol);
    const base = entry.symbol.replace(/\.NS$/, '');
    out.push({ ...entry, lotSize: lotSizes[base] ?? null });
  }
  return out;
}

module.exports = { UNIVERSE, INDICES, FNO_EXTRA, buildFnoSymbols };
