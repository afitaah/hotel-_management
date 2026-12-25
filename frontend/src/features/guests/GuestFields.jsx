import React, { useMemo } from "react";
import { Field } from "../../shared/ui";
import { SearchPicker } from "../../shared/SearchPicker";
import "./guest-fields.css";

const idTypes = [
  { value: "NATIONAL_ID", label: "National ID" },
  { value: "PASSPORT", label: "Passport" },
  { value: "DRIVER_LICENSE", label: "Driver license" },
  { value: "OTHER", label: "Other" },
];

const codes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const names = new Intl.DisplayNames(["en"], {type:"region"});
const synonyms = {AE:"uae", GB:"uk britain", US:"usa america", TR:"turkey", CI:"ivory coast",
  SO:"somali", ET:"ethiopian", KE:"kenyan", CD:"drc", CZ:"czech republic"};
const countries = codes.map(code => {
  const label = names.of(code);
  const plain = label.normalize("NFD").replace(/\p{M}/gu,"").replace(/[\u2019']/g,"");
  return {code, label, value:label, keywords:[code,plain,synonyms[code]].join(" ")};
}).sort((a,b)=>a.label.localeCompare(b.label,"en"));

export function defaultNationality(country="ET") {
  return countries.find(o=>o.code===country)?.value || "";
}

export function nationalityOptions(country, value) {
  const local = defaultNationality(country);
  const options = countries.slice().sort((a,b)=>Number(b.value===local)-Number(a.value===local));
  // Keep older free-text entries intact until staff choose a replacement.
  if(value && !options.some(o=>o.value===value)) options.unshift({label:value,value});
  return options;
}

export function GuestFields({data, update, country, prefix=""}) {
  const nationality=data[prefix+"nationality"];
  const options=useMemo(()=>nationalityOptions(country,nationality),[country,nationality]);
  const bind=key=>({name:prefix+key,value:data[prefix+key],onChange:update});
  return <>
    <Field label="Full name" {...bind("name")} placeholder="Guest's full name" pattern=".*\S.*"/>
    <Field label="Mobile number" {...bind("phone")} type="tel" placeholder="Include country code"
      pattern=".*[0-9].*" title="Enter a mobile number with digits."/>
    <div className="guest-country">
      <SearchPicker label="Nationality" {...bind("nationality")} placeholder="Search countries"
        options={options} optional/>
    </div>
    <Field label="Email (optional)" {...bind("email")} type="email" required={false} placeholder="guest@example.com"/>
    <Field label="ID document (optional)" {...bind("id_type")} options={idTypes} required={false} placeholder="No document selected"/>
    <Field label="ID number (optional)" {...bind("id_number")} required={false} placeholder="Document number"/>
  </>;
}
