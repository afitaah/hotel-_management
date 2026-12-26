const prefixes = new Map(Object.entries({
  SINGLE:"SGL", DOUBLE:"DBL", DELUXE:"DLX", TWIN:"TWN", FAMILY:"FAM", SUITE:"STE", STANDARD:"STD"
}));

// Preview only. The API allocates under a hotel lock when the user confirms.
export function codeGenerator(types) {
  const used = new Set(types.map(t=>t.type_code).filter(Boolean));
  let sequence = 0;
  for (const code of used) sequence = Math.max(sequence, Number(code.slice(3)));
  return name => {
    const upper = name.trim().toUpperCase();
    if (!upper) return "";
    const prefix = prefixes.get(upper.replace(/ ROOM$/, "")) ||
      (upper.replace(/[^A-Z]/g, "") || "RMT").padEnd(3,"X").slice(0,3);
    for (let n = sequence < 999 ? sequence+1 : 1; n<=999; n++) {
      const code = prefix + String(n).padStart(3,"0");
      if (!used.has(code)) {
        used.add(code);
        sequence = Math.max(sequence,n);
        return code;
      }
    }
    return "";
  };
}

export const typeHeaders = ["Type name","Nightly price","Guest capacity"];
export const roomHeaders = ["Room number","Type code","Floor"];
export function parseRows(text, creatingTypes) {
  const headers = creatingTypes ? typeHeaders : roomHeaders;
  const rows = [];
  for (const [i,line] of text.split(/\r?\n/).entries()) {
    if(!line.trim()) continue;
    const cells = line.split("\t").map(v=>v.trim());
    if(!rows.length && cells.length===3 && headers.every((h,j)=>h.toLowerCase()===cells[j].toLowerCase())) continue;
    if(rows.length>=100) throw Error("Import up to 100 rows at a time.");
    if(cells.length>3) throw Error("Row "+(i+1)+" has extra columns. Paste only "+headers.join(", ")+".");
    while(cells.length<3) cells.push("");
    rows.push({line:i+1,cells});
  }
  if(!rows.length) throw Error("Paste at least one data row from Excel.");
  return rows;
}

export function reviewRows(rows, creatingTypes, types, rooms) {
  const existing = new Map((creatingTypes ? types : rooms).map(r=>[(creatingTypes?r.name:r.number).trim().toLowerCase(),r]));
  const seen = new Map();
  const lookup = new Map(types.filter(t=>t.active!==false && t.type_code).map(t=>[t.type_code,t.name]));
  const next = codeGenerator(types);
  return rows.map(({line,cells})=>{
    const [first,second,third] = cells.map(v=>v.trim());
    const key = first.toLowerCase();
    const match = existing.get(key);
    const errors = ["","",""];
    const label = creatingTypes?"Room type":"Room";
    if(!first) errors[0]=creatingTypes?"Enter a type name.":"Enter a room number.";
    else if(match) {
      const detail = !creatingTypes && match.type ? " as "+match.type : "";
      errors[0]=label+" "+first+" already exists"+detail+". "+(creatingTypes?"Use a different name.":"Choose another room number.");
    } else if(seen.has(key)) errors[0]=label+" "+first+" repeats row "+seen.get(key)+". Change it or remove this row.";
    else seen.set(key,line);
    const code = creatingTypes ? next(first) : second.toUpperCase();
    if(creatingTypes) {
      if(!/^\d{1,12}(\.\d{1,2})?$/.test(second) || Number(second)<=0) errors[1]="Enter a positive price with up to two decimals.";
      if(!/^\d+$/.test(third) || +third<1 || +third>2147483647) errors[2]="Enter a whole guest count of at least 1.";
      if(!code) errors[0] ||= "No codes available for this prefix.";
    } else if(!lookup.has(code)) errors[1]=code?code+" is unavailable. Choose an active type.":"Choose a room type.";
    return {line,cells,errors,error:errors.find(Boolean),detail:creatingTypes?code:lookup.get(code),
      value:creatingTypes?{name:first,rate:second,capacity:third}:{number:first,type_code:code,floor:third}};
  });
}
