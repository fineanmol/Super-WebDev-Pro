// Realistic, clearly fictional test data for the Form Filler. Emails use the
// reserved example.com / example.org domains and phone numbers the 555-01xx
// range set aside for fiction, so filled forms never reach a real person.
const FIRST = ["Olivia", "Liam", "Emma", "Noah", "Ava", "Mateo", "Sofia", "Lucas", "Mia", "Elijah", "Amara", "Kenji", "Priya", "Jonas", "Leila", "Diego", "Hannah", "Arjun", "Chloe", "Felix", "Zara", "Omar", "Ingrid", "Tomás"];
const LAST = ["Johnson", "Garcia", "Müller", "Nguyen", "Okafor", "Rossi", "Kowalski", "Tanaka", "Silva", "Andersen", "Patel", "Dubois", "Haddad", "Fischer", "Lopez", "Kim", "Murphy", "Novak", "Schmidt", "Bennett"];
const STREETS = ["Maple Avenue", "Oak Street", "Harbor Road", "Sunset Boulevard", "Elm Court", "Station Road", "Willow Lane", "Park Place", "Riverside Drive", "Cedar Way"];
const CITIES = [
  ["Springfield", "IL", "62704", "United States", "US"], ["Portland", "OR", "97205", "United States", "US"],
  ["Austin", "TX", "78701", "United States", "US"], ["Denver", "CO", "80202", "United States", "US"],
  ["Toronto", "ON", "M5V 2T6", "Canada", "CA"], ["Manchester", "England", "M1 1AE", "United Kingdom", "GB"],
  ["Berlin", "Berlin", "10115", "Germany", "DE"], ["Melbourne", "VIC", "3000", "Australia", "AU"],
];
const COMPANIES = ["Northwind Labs", "Bluefin Analytics", "Acorn & Pine", "Lumen Works", "Copperleaf Studio", "Brightline Systems", "Orbit Freight", "Juniper Health"];
const TITLES = ["Product Designer", "Frontend Engineer", "QA Lead", "Marketing Manager", "Data Analyst", "Customer Success Lead", "Site Reliability Engineer"];
const WORDS = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat".split(" ");

const rnd = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rnd(a.length)];
const pad = (n, w = 2) => String(n).padStart(w, "0");
const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export function makePersona() {
  const first = pick(FIRST), last = pick(LAST);
  const [city, state, zip, country, countryCode] = pick(CITIES);
  const year = 1960 + rnd(45), month = 1 + rnd(12), day = 1 + rnd(28);
  const company = pick(COMPANIES);
  const user = `${slug(first)}.${slug(last)}${rnd(90) + 10}`;
  const sym = "!#$%*+?";
  const password = `${pick(["Blue", "Quiet", "Rapid", "Silver", "Brave"])}${pick(["Falcon", "River", "Maple", "Comet", "Harbor"])}${rnd(900) + 100}${pick(sym.split(""))}`;
  return {
    first, last, full: `${first} ${last}`, user,
    email: `${user}@example.com`,
    phone: `+1 555-01${pad(rnd(100))}`,
    phoneDigits: `55501${pad(rnd(100))}`,
    street: `${rnd(9800) + 100} ${pick(STREETS)}`, street2: `Apt ${rnd(40) + 1}`,
    city, state, zip, country, countryCode,
    company, title: pick(TITLES),
    website: `https://www.example.org/${slug(first)}`,
    birth: `${year}-${pad(month)}-${pad(day)}`,
    password,
    card: "4242424242424242", cvc: String(rnd(900) + 100), cardExp: `${pad(1 + rnd(12))}/${pad((new Date().getFullYear() + 2 + rnd(3)) % 100)}`,
  };
}

export function sentence(words = 8) {
  const w = Array.from({ length: words }, () => pick(WORDS));
  const s = w.join(" ");
  return s[0].toUpperCase() + s.slice(1) + ".";
}

export function paragraph() {
  return Array.from({ length: 2 + rnd(2) }, () => sentence(6 + rnd(8))).join(" ");
}

// Every key a field can be classified as, for the drawer's field list.
export const KINDS = [
  "email", "password", "first", "last", "full", "user", "phone", "street", "street2", "city", "state", "zip",
  "country", "company", "title", "website", "birth", "card", "cvc", "cardExp", "search", "message", "text",
];

// Classifies a field by autocomplete, type and its name/id/label/placeholder.
export function classify(el, labelText = "") {
  const type = (el.type || "").toLowerCase();
  const ac = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).filter((t) => !/^(section-|shipping|billing|home|work|mobile|fax|pager)/.test(t)).pop() || "";
  const AC = {
    email: "email", "new-password": "password", "current-password": "password", "given-name": "first", "family-name": "last",
    name: "full", username: "user", tel: "phone", "tel-national": "phone", "street-address": "street", "address-line1": "street",
    "address-line2": "street2", "address-level2": "city", "address-level1": "state", "postal-code": "zip", country: "country",
    "country-name": "country", organization: "company", "organization-title": "title", url: "website", bday: "birth",
    "cc-number": "card", "cc-csc": "cvc", "cc-exp": "cardExp", "cc-name": "full",
  };
  if (AC[ac]) return AC[ac];
  if (type === "email") return "email";
  if (type === "password") return "password";
  if (type === "tel") return "phone";
  if (type === "url") return "website";
  if (type === "search") return "search";
  const hint = `${el.name || ""} ${el.id || ""} ${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-label") || ""} ${labelText}`.toLowerCase();
  const rules = [
    [/e-?mail/, "email"], [/pass(word)?|pwd/, "password"],
    [/user.?name|login|handle|nick/, "user"],
    [/first.?name|given|fname|vorname|prénom/, "first"], [/last.?name|surname|family|lname|nachname/, "last"],
    [/phone|mobile|\btel\b|cell/, "phone"],
    [/address.?(line)?.?2|apt|suite|unit/, "street2"], [/street|address|addr/, "street"],
    [/city|town/, "city"], [/state|province|region|county/, "state"], [/zip|postal|post.?code|plz/, "zip"], [/country|nation/, "country"],
    [/company|organi[sz]ation|employer|business/, "company"], [/job|title|position|role/, "title"],
    [/full.?name|your.?name|\bname\b/, "full"],
    [/web.?site|homepage|\burl\b|link/, "website"], [/birth|dob|bday/, "birth"],
    [/card.?num|cc.?num|credit/, "card"], [/cvc|cvv|security.?code/, "cvc"], [/expir|exp.?date/, "cardExp"],
    [/message|comment|bio|about|description|notes?|feedback|question/, "message"],
    [/search|query|\bq\b/, "search"],
  ];
  for (const [re, kind] of rules) if (re.test(hint)) return kind;
  return el.tagName === "TEXTAREA" ? "message" : "text";
}

export function valueFor(kind, p) {
  switch (kind) {
    case "email": return p.email;
    case "password": return p.password;
    case "first": return p.first;
    case "last": return p.last;
    case "full": return p.full;
    case "user": return p.user;
    case "phone": return p.phone;
    case "street": return p.street;
    case "street2": return p.street2;
    case "city": return p.city;
    case "state": return p.state;
    case "zip": return p.zip;
    case "country": return p.country;
    case "company": return p.company;
    case "title": return p.title;
    case "website": return p.website;
    case "birth": return p.birth;
    case "card": return p.card;
    case "cvc": return p.cvc;
    case "cardExp": return p.cardExp;
    case "search": return pick(["pricing", "documentation", "getting started", "status"]);
    case "message": return paragraph();
    default: return sentence(3 + rnd(3)).replace(/\.$/, "");
  }
}

// Values for typed inputs that ignore the persona (dates, numbers, colours).
export function typedValue(el, preferred = null) {
  const type = (el.type || "").toLowerCase();
  const now = new Date();
  const d = new Date(now.getTime() + (rnd(120) - 30) * 864e5);
  const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const clampDate = (v) => {
    if (el.min && v < el.min) return el.min;
    if (el.max && v > el.max) return el.max;
    return v;
  };
  // A random day inside [min, max] when both are set.
  const inRange = () => {
    const lo = Date.parse(el.min), hi = Date.parse(el.max);
    if (Number.isNaN(lo) || Number.isNaN(hi) || hi < lo) return null;
    const r = new Date(lo + rnd(Math.floor((hi - lo) / 864e5) + 1) * 864e5);
    return `${r.getUTCFullYear()}-${pad(r.getUTCMonth() + 1)}-${pad(r.getUTCDate())}`;
  };
  switch (type) {
    case "date":
      if (preferred && (!el.min || preferred >= el.min) && (!el.max || preferred <= el.max)) return preferred;
      return (el.min && el.max && inRange()) || clampDate(ymd);
    case "datetime-local": return clampDate(`${ymd}T${pad(8 + rnd(10))}:${pick(["00", "15", "30", "45"])}`);
    case "time": return `${pad(8 + rnd(10))}:${pick(["00", "15", "30", "45"])}`;
    case "month": return clampDate(ymd.slice(0, 7));
    case "week": {
      const onejan = new Date(d.getFullYear(), 0, 1);
      const wk = Math.min(52, Math.max(1, Math.ceil(((d - onejan) / 864e5 + onejan.getDay() + 1) / 7)));
      return `${d.getFullYear()}-W${pad(wk)}`;
    }
    case "color": return `#${pad(rnd(256).toString(16))}${pad(rnd(256).toString(16))}${pad(rnd(256).toString(16))}`;
    case "number":
    case "range": {
      const min = el.min !== "" && !isNaN(+el.min) ? +el.min : (type === "range" ? 0 : 1);
      const max = el.max !== "" && !isNaN(+el.max) ? +el.max : (type === "range" ? 100 : Math.max(min + 99, min));
      const step = el.step && el.step !== "any" && !isNaN(+el.step) && +el.step > 0 ? +el.step : 1;
      const steps = Math.floor((max - min) / step);
      const v = min + rnd(steps + 1) * step;
      const decimals = (String(step).split(".")[1] || "").length;
      return v.toFixed(decimals);
    }
  }
  return null;
}
