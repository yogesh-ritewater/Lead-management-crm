// Fills in the district of leads that have none, from the sheet's District text (spelling mistakes allowed)
// or, failing that, from the address (district names, Marathi/Hindi spellings, and towns/talukas → district).
// Only touches leads whose district is empty. A lead whose District cell names another state's district
// ("Patna", "Jabalpur") or only a state ("Bihar") is moved to that state (and district).
//
//   npx tsx scripts/fill-districts.ts                 dry run on the local database (prints what it would do)
//   npx tsx scripts/fill-districts.ts --apply         writes, after saving the changed lead ids to migration-output/
//   add --env .env.supabase to run on live (uses its DIRECT_URL)
import { config, parse } from "dotenv";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { Client } from "pg";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const envFile = args.includes("--env") ? args[args.indexOf("--env") + 1] : null;
config({ quiet: true });
const url = envFile ? parse(readFileSync(envFile)).DIRECT_URL : process.env.DATABASE_URL;
if (!url) throw new Error("No database URL");
const where = envFile ? "live" : "local";

// Towns, talukas and areas → their district (Maharashtra). Names that belong to two districts are left out.
const TOWNS: Record<string, string[]> = {
  Thane: ["Kalyan", "Dombivli", "Dombivali", "Bhiwandi", "Ulhasnagar", "Ambarnath", "Ambernath", "Badlapur", "Mira Road", "Mira Bhayandar", "Bhayandar", "Bhayander", "Shahapur", "Murbad", "Titwala", "Navi Mumbai", "New Bombay", "Vashi", "Washi", "Airoli", "Ghansoli", "Kopar Khairane", "Koparkhairane", "Nerul", "Belapur", "CBD Belapur", "Mumbra", "Kalwa", "Turbhe", "Sanpada", "Seawoods", "Diva"],
  Raigad: ["Panvel", "Kharghar", "Kamothe", "Kalamboli", "Ulwe", "Uran", "Alibag", "Alibaug", "Pen", "Karjat", "Khopoli", "Mahad", "Roha", "Shrivardhan", "Murud", "Nagothane", "Mangaon", "Taloja", "Dronagiri", "Khalapur", "Raigarh"],
  Palghar: ["Virar", "Vasai", "Nalasopara", "Nala Sopara", "Boisar", "Dahanu", "Wada", "Jawhar", "Talasari", "Mokhada", "Vikramgad", "Safale"],
  "Mumbai Suburban": ["Andheri", "Borivali", "Borivli", "Kandivali", "Kandivli", "Malad", "Goregaon", "Bandra", "Kurla", "Ghatkopar", "Mulund", "Bhandup", "Vikhroli", "Powai", "Chembur", "Dahisar", "Santacruz", "Vile Parle", "Jogeshwari", "Juhu", "Kanjurmarg", "Govandi", "Mankhurd", "Khar", "Mumbai", "Bombay"],
  "Mumbai City": ["Colaba", "Dadar", "Worli", "Byculla", "Parel", "Lower Parel", "Sion", "Mahim", "Matunga", "Girgaon", "Wadala", "Sewri", "Mazgaon", "Malabar Hill", "Tardeo", "Grant Road", "Churchgate", "Marine Lines"],
  Pune: ["Pimpri", "Chinchwad", "Pimpri Chinchwad", "PCMC", "Hadapsar", "Baramati", "Indapur", "Daund", "Shirur", "Junnar", "Ambegaon", "Rajgurunagar", "Chakan", "Talegaon", "Lonavala", "Lonavla", "Maval", "Bhor", "Purandar", "Saswad", "Mulshi", "Velhe", "Wagholi", "Kharadi", "Hinjewadi", "Hinjawadi", "Wakad", "Kothrud", "Katraj", "Bhosari", "Akurdi", "Nigdi", "Dehu Road", "Alandi", "Uruli Kanchan", "Jejuri", "Manchar", "Narayangaon", "Pimple Saudagar", "Viman Nagar", "Kondhwa", "Undri", "Moshi", "Ravet", "Koregaon Park", "Bhima Koregaon", "Koregaon Bhima"],
  Satara: ["Karad", "Phaltan", "Wai", "Mahabaleshwar", "Panchgani", "Khatav", "Vaduj", "Dahiwadi", "Jaoli", "Medha", "Khandala", "Lonand", "Rahimatpur", "Umbraj", "Koregaon"],
  Sangli: ["Miraj", "Islampur", "Walwa", "Tasgaon", "Jath", "Vita", "Atpadi", "Kavathe Mahankal", "Palus", "Shirala", "Kadegaon", "Kupwad"],
  Kolhapur: ["Ichalkaranji", "Jaysingpur", "Kagal", "Gadhinglaj", "Chandgad", "Ajara", "Radhanagari", "Shirol", "Hatkanangale", "Hatkanangle", "Panhala", "Shahuwadi", "Karvir", "Gaganbawada", "Bhudargad", "Gargoti", "Murgud", "Peth Vadgaon"],
  Solapur: ["Pandharpur", "Barshi", "Akkalkot", "Mangalwedha", "Mohol", "Madha", "Karmala", "Malshiras", "Akluj", "Sangola", "Kurduwadi", "Natepute"],
  Nashik: ["Malegaon", "Sinnar", "Igatpuri", "Niphad", "Yeola", "Nandgaon", "Chandwad", "Dindori", "Kalwan", "Satana", "Baglan", "Deola", "Trimbakeshwar", "Trimbak", "Surgana", "Ozar", "Lasalgaon", "Manmad", "Pimpalgaon Baswant", "Ghoti"],
  Ahilyanagar: ["Shirdi", "Rahata", "Kopargaon", "Sangamner", "Shrirampur", "Rahuri", "Newasa", "Nevasa", "Shevgaon", "Pathardi", "Jamkhed", "Shrigonda", "Parner", "Akole"],
  Jalgaon: ["Bhusawal", "Chalisgaon", "Amalner", "Pachora", "Jamner", "Chopda", "Erandol", "Dharangaon", "Yawal", "Raver", "Faizpur", "Parola", "Bhadgaon", "Muktainagar", "Bodwad", "Savda"],
  Dhule: ["Shirpur", "Sakri", "Shindkheda", "Dondaicha"],
  Nandurbar: ["Shahada", "Navapur", "Taloda", "Akkalkuwa", "Dhadgaon"],
  "Chhatrapati Sambhajinagar": ["Paithan", "Vaijapur", "Gangapur", "Kannad", "Sillod", "Soegaon", "Khultabad", "Phulambri", "Waluj"],
  Jalna: ["Ambad", "Bhokardan", "Partur", "Badnapur", "Ghansawangi", "Mantha", "Jafrabad"],
  Beed: ["Ambajogai", "Majalgaon", "Parli", "Parli Vaijnath", "Kaij", "Georai", "Gevrai", "Patoda", "Wadwani", "Dharur", "Bid"],
  Latur: ["Udgir", "Ausa", "Nilanga", "Ahmedpur", "Chakur", "Renapur", "Deoni", "Jalkot"],
  Dharashiv: ["Tuljapur", "Omerga", "Umarga", "Paranda", "Bhoom", "Lohara"],
  Nanded: ["Degloor", "Deglur", "Mukhed", "Kinwat", "Hadgaon", "Bhokar", "Biloli", "Kandhar", "Naigaon", "Mudkhed", "Ardhapur", "Umri", "Dharmabad", "Himayatnagar"],
  Parbhani: ["Gangakhed", "Jintur", "Pathri", "Purna", "Sailu", "Selu", "Sonpeth", "Manwat", "Palam"],
  Hingoli: ["Basmat", "Vasmat", "Kalamnuri", "Sengaon", "Aundha Nagnath"],
  Akola: ["Akot", "Balapur", "Barshitakli", "Murtizapur", "Murtijapur", "Patur", "Telhara"],
  Washim: ["Karanja Lad", "Mangrulpir", "Risod", "Manora"],
  Amravati: ["Achalpur", "Paratwada", "Anjangaon", "Chandur Railway", "Chandur Bazar", "Daryapur", "Dharni", "Chikhaldara", "Morshi", "Warud", "Nandgaon Khandeshwar", "Teosa", "Dhamangaon", "Bhatkuli"],
  Buldhana: ["Khamgaon", "Malkapur", "Shegaon", "Chikhli", "Mehkar", "Jalgaon Jamod", "Nandura", "Motala", "Lonar", "Sindkhed Raja", "Deulgaon Raja", "Sangrampur", "Buldana"],
  Yavatmal: ["Pusad", "Wani", "Darwha", "Digras", "Umarkhed", "Ghatanji", "Pandharkawada", "Kelapur", "Ner", "Arni", "Babhulgaon", "Mahagaon", "Ralegaon", "Maregaon", "Zari Jamni", "Yeotmal"],
  Wardha: ["Hinganghat", "Arvi", "Deoli", "Pulgaon", "Seloo", "Samudrapur", "Sevagram"],
  Nagpur: ["Kamptee", "Kamthi", "Hingna", "Katol", "Umred", "Ramtek", "Saoner", "Kalmeshwar", "Parseoni", "Mouda", "Narkhed", "Kuhi", "Bhiwapur", "Butibori", "Koradi", "Khaparkheda", "Kanhan"],
  Bhandara: ["Tumsar", "Sakoli", "Pauni", "Mohadi", "Lakhani", "Lakhandur"],
  Gondia: ["Tirora", "Amgaon", "Arjuni Morgaon", "Sadak Arjuni", "Salekasa", "Gondiya"],
  Chandrapur: ["Ballarpur", "Ballarshah", "Warora", "Bhadravati", "Brahmapuri", "Chimur", "Rajura", "Nagbhid", "Gadchandur", "Korpana", "Sindewahi", "Gondpipri", "Pombhurna", "Saoli", "Ghugus"],
  Gadchiroli: ["Armori", "Desaiganj", "Wadsa", "Aheri", "Chamorshi", "Kurkheda", "Dhanora", "Etapalli", "Sironcha"],
  Ratnagiri: ["Chiplun", "Dapoli", "Guhagar", "Rajapur", "Lanja", "Sangameshwar", "Mandangad"],
  Sindhudurg: ["Kudal", "Sawantwadi", "Malvan", "Kankavli", "Vengurla", "Devgad", "Dodamarg", "Vaibhavwadi"],
};

// Marathi / Hindi spellings of the districts.
const DEVANAGARI: Record<string, string[]> = {
  Ahilyanagar: ["अहिल्यानगर", "अहमदनगर"], Akola: ["अकोला"], Amravati: ["अमरावती"], Beed: ["बीड"], Bhandara: ["भंडारा"],
  Buldhana: ["बुलढाणा", "बुलडाणा"], Chandrapur: ["चंद्रपूर", "चंद्रपुर"], "Chhatrapati Sambhajinagar": ["छत्रपती संभाजीनगर", "संभाजीनगर", "औरंगाबाद"],
  Dharashiv: ["धाराशिव", "उस्मानाबाद"], Dhule: ["धुळे", "धुले"], Gadchiroli: ["गडचिरोली"], Gondia: ["गोंदिया"], Hingoli: ["हिंगोली"],
  Jalgaon: ["जळगाव", "जलगांव"], Jalna: ["जालना"], Kolhapur: ["कोल्हापूर", "कोल्हापुर"], Latur: ["लातूर", "लातुर"], "Mumbai Suburban": ["मुंबई"],
  Nagpur: ["नागपूर", "नागपुर"], Nanded: ["नांदेड"], Nandurbar: ["नंदुरबार"], Nashik: ["नाशिक", "नासिक"], Palghar: ["पालघर"],
  Parbhani: ["परभणी"], Pune: ["पुणे"], Raigad: ["रायगड"], Ratnagiri: ["रत्नागिरी"], Sangli: ["सांगली"], Satara: ["सातारा"],
  Sindhudurg: ["सिंधुदुर्ग"], Solapur: ["सोलापूर", "सोलापुर"], Thane: ["ठाणे"], Wardha: ["वर्धा"], Washim: ["वाशिम"], Yavatmal: ["यवतमाळ", "यवतमाल"],
};

// Common misspellings of short district names (short names are not spell-matched).
const MISSPELT: Record<string, string[]> = {
  Nashik: ["Nasik", "Nashil", "Naishik", "Nashick"], Sangli: ["Sangali", "Sanglee"], Wardha: ["Vardha"], Washim: ["Wasim", "Vashim"],
  Nagpur: ["Nagour"], Gondia: ["Gondiya", "Gondiaa"], Satara: ["Satra"], Akola: ["Akkola"], Beed: ["Bid"],
  Latur: ["Latoor"], Dhule: ["Dhulia"], Jalna: ["Jalana"], Thane: ["Thana", "Thanae"], Pune: ["Poona", "Puna"],
  Bhandara: ["Bhandra", "Bhanadra"], "Chhatrapati Sambhajinagar": ["Sambhaji Nagar", "Sambhajinager", "Chh Sambhajinagar"], Hingoli: ["Hingole"], Nanded: ["Nandad"],
};

// Aliases too common inside addresses to trust there ("Gandhi Nagar").
const NOT_IN_ADDRESS = new Set(["nagar", "bid", "pen", "wani", "ner", "purna", "wada", "khar", "diva", "palam", "madha", "selu", "umri"]);

const norm = (s: string) =>
  s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
const NOISE = /\b(district|dist|distt|jilha|jila|zilla|taluka|tal|tq|city|maharashtra|mh|india|callback|east|west|north|south|rural|urban)\b|जिल्हा|जिला|तालुका/gu;

function lev(a: string, b: string) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}


type Key = { key: string; districtId: number; generic: boolean; town: boolean; name?: boolean };

async function main() {
  const db = new Client({ connectionString: url });
  await db.connect();
  const ds = (await db.query<{ id: number; name: string; aliases: string[]; state_id: number }>(
    "select id, name, aliases, state_id from districts",
  )).rows;
  const keysByState = new Map<number, Key[]>();
  for (const d of ds) {
    const list = keysByState.get(d.state_id) ?? [];
    const add = (k: string, town = false, name = false) => {
      const key = norm(k);
      if (key) list.push({ key, districtId: d.id, generic: key === "mumbai" || key === "bombay" || key === "मुंबई", town, name });
    };
    add(d.name, false, true);
    d.aliases.forEach((a) => add(a));
    (DEVANAGARI[d.name] ?? []).forEach((a) => add(a));
    (MISSPELT[d.name] ?? []).forEach((a) => add(a));
    (TOWNS[d.name] ?? []).forEach((a) => add(a, true));
    keysByState.set(d.state_id, list);
  }
  // Longest first, so "navi mumbai" wins over "mumbai" and "mumbai city" over "mumbai".
  for (const l of keysByState.values()) l.sort((a, b) => b.key.length - a.key.length);
  const nameOf = new Map(ds.map((d) => [d.id, d.name]));

  /** Districts named in a text, in order of appearance (phrases matched whole; each spot used once). */
  function found(text: string, keys: Key[], inAddress: boolean) {
    let t = ` ${norm(text)} `;
    const hits: { k: Key; at: number; marked: boolean }[] = [];
    for (const k of keys) {
      // Short, common words ("Nagar" in "Gopal Nagar") only count when they are the whole District cell.
      if (NOT_IN_ADDRESS.has(k.key) && (inAddress || norm(text) !== k.key)) continue;
      const at = t.indexOf(` ${k.key} `);
      if (at < 0) continue;
      const before = t.slice(Math.max(0, at - 14), at);
      hits.push({ k, at, marked: /(dist|district|distt|jilha|jila|जिल्हा|जिला)\s*$/u.test(before.trim() + " ") || /dist\w*\s*$/.test(before) });
      t = t.slice(0, at + 1) + "#".repeat(k.key.length) + t.slice(at + 1 + k.key.length);
    }
    return hits.sort((a, b) => a.at - b.at);
  }
  function choose(hits: ReturnType<typeof found>) {
    if (!hits.length) return null;
    const marked = hits.find((h) => h.marked);
    if (marked) return marked.k.districtId;
    // A district written by name beats a town (town names repeat: Malkapur is in Buldhana and Kolhapur).
    const named = hits.filter((h) => !h.k.town && !h.k.generic);
    const specific = hits.filter((h) => !h.k.generic);
    const pool = named.length ? named : specific.length ? specific : hits;
    return pool[pool.length - 1].k.districtId; // addresses run village → town → district: the last one wins
  }
  /** Spelling mistakes: the whole cleaned text, or one long word, close to a district name. */
  function fuzzy(text: string, keys: Key[], wholeToo: boolean) {
    const t = norm(text.replace(NOISE, " ")).replace(NOISE, " ").replace(/\s+/g, " ").trim();
    if (!t) return null;
    // Careful: many villages differ from a town by one letter (Kalegaon / Malegaon, Koregaon / Goregaon).
    // District names: 1 wrong letter from 6 letters, 2 from 10. Towns: 1 wrong letter, 9+ letters only.
    const ids = new Set<number>();
    const tryOne = (w: string) => {
      if (!/^[a-z ]+$/.test(w)) return;
      for (const k of keys) {
        if (NOT_IN_ADDRESS.has(k.key) || !/^[a-z ]+$/.test(k.key)) continue;
        if (w[0] !== k.key[0]) continue; // Malgaon is not Jalgaon
        const minLen = wholeToo ? 7 : 8; // inside an address, only longer names (Sonapur is not Solapur)
        const allowed = k.town ? (k.key.length >= 9 ? 1 : 0) : k.key.length >= 10 && k.name ? 2 : k.key.length >= minLen ? 1 : 0;
        if (allowed && Math.abs(w.length - k.key.length) <= allowed && lev(w, k.key) <= allowed) ids.add(k.districtId);
      }
    };
    if (wholeToo) tryOne(t);
    for (const w of t.split(" ")) tryOne(w);
    return ids.size === 1 ? [...ids][0] : null; // two different districts close → don't guess
  }

  const leads = (await db.query<{ id: number; state_id: number; district_raw: string | null; address: string | null }>(
    "select id, state_id, district_raw, address from leads where district_id is null",
  )).rows;
  const states = (await db.query<{ id: number; code: string; name: string }>("select id, code, name from states")).rows;
  // A District cell that names only a state.
  const STATE_WORDS: Record<string, string[]> = { BR: ["bihar"], MP: ["madhya pradesh", "mp"] };
  const stateOnly = new Map<string, number>();
  for (const st of states) for (const w of [norm(st.name), ...(STATE_WORDS[st.code] ?? [])]) stateOnly.set(w, st.id);
  const stateOfDistrict = new Map(ds.map((d) => [d.id, d.state_id]));
  const changes: { id: number; districtId: number | null; stateId: number | null; how: string; from: string }[] = [];
  for (const l of leads) {
    const keys = keysByState.get(l.state_id) ?? [];
    const raw = l.district_raw?.trim() || "";
    const addr = l.address?.trim() || "";
    let id: number | null = null, how = "";
    if (raw) { id = choose(found(raw, keys, false)); how = "district"; }
    if (!id && raw) { id = fuzzy(raw, keys, true); how = "district (spelling)"; }
    if (!id && addr) { id = choose(found(addr, keys, true)); how = "address"; }
    if (!id && addr) { id = fuzzy(addr, keys, false); how = "address (spelling)"; }
    if (id) { changes.push({ id: l.id, districtId: id, stateId: null, how, from: (raw ? `[${raw}] ` : "") + addr.slice(0, 70) }); continue; }
    if (!raw) continue;
    // Another state's district, written by name or alias (not towns, no spelling guesses): moved to that state.
    const other = [...keysByState].filter(([sid]) => sid !== l.state_id).flatMap(([, ks]) => ks.filter((k) => !k.town && !k.generic));
    const hit = choose(found(raw, other, false));
    if (hit) { changes.push({ id: l.id, districtId: hit, stateId: stateOfDistrict.get(hit)!, how: "other state's district", from: `[${raw}]` }); continue; }
    const sid = stateOnly.get(norm(raw.replace(/\(.*\)/g, " ")));
    if (sid && sid !== l.state_id) changes.push({ id: l.id, districtId: null, stateId: sid, how: "state only", from: `[${raw}]` });
  }

  const tally = (f: (c: (typeof changes)[number]) => string) =>
    Object.entries(changes.reduce<Record<string, number>>((m, c) => ((m[f(c)] = (m[f(c)] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
  console.log(`${where}: ${leads.length} leads with no district; ${changes.length} can be filled`);
  console.log("by source:", JSON.stringify(tally((c) => c.how)));
  const stateName = new Map(states.map((s) => [s.id, s.name]));
  console.log("by district:", tally((c) => (c.stateId ? `${stateName.get(c.stateId)}/` : "") + (c.districtId ? nameOf.get(c.districtId)! : "(no district)")).map(([k, v]) => `${k} ${v}`).join(", "));
  if (!APPLY) {
    for (const how of ["district (spelling)", "address", "address (spelling)", "other state's district", "state only"]) {
      const s = changes.filter((c) => c.how === how);
      console.log(`\n-- samples: ${how}`);
      for (const c of s.sort(() => Math.random() - 0.5).slice(0, how === "address" ? 30 : 25)) console.log(`${(c.districtId ? nameOf.get(c.districtId)! : stateName.get(c.stateId!)!).padEnd(16)} ← ${c.from}`);
    }
    await db.end();
    return;
  }

  mkdirSync("migration-output", { recursive: true });
  // One file per run (date and time), so a later run never overwrites an earlier backup.
  const backup = `migration-output/district_fill_${where}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
  if (existsSync(backup)) throw new Error(`${backup} already exists`);
  writeFileSync(backup, "lead_id,district_id,new_state_id,how\n" + changes.map((c) => `${c.id},${c.districtId ?? ""},${c.stateId ?? ""},${c.how}`).join("\n"));
  await db.query("begin");
  for (let i = 0; i < changes.length; i += 2000) {
    const part = changes.slice(i, i + 2000);
    await db.query(
      `update leads l set district_id = v.d, state_id = coalesce(v.s, l.state_id), updated_at = now()
         from unnest($1::int[], $2::int[], $3::int[]) v(id, d, s) where l.id = v.id and l.district_id is null`,
      [part.map((c) => c.id), part.map((c) => c.districtId), part.map((c) => c.stateId)],
    );
  }
  await db.query("commit");
  const left = (await db.query("select count(*)::int n from leads where district_id is null")).rows[0].n;
  console.log(`applied; saved ${backup} (undo: district_id = null, and state back to Maharashtra for new_state_id rows); still without district: ${left}`);
  await db.end();
}
main().catch((e) => { console.error(String(e).replace(/postgres(ql)?:\/\/\S+/g, "postgres://…")); process.exit(1); });
