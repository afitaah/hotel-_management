import React, {useState} from "react";
import {Button, Metric, PageHead, Panel, Table} from "../../shared/ui";
import {useData} from "../../shared/useData";

function hundredths(value) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction=""] = value.split(".");
  return BigInt(whole)*100n + BigInt(fraction.padEnd(2,"0"));
}

function cents(amount) {
  return amount.startsWith("-") ? -hundredths(amount.slice(1)) : hundredths(amount);
}

export function estimate(rows, rate, monthly) {
  if (rate.length > 6 || monthly.length > 17) return null;
  const percent = hundredths(rate), fixed = hundredths(monthly);
  if (percent === null || percent > 10000n || fixed === null) return null;
  return rows.map(row => {
    const rooms = cents(row.rooms), sales = cents(row.sales);
    const fee = fixed + (rooms * percent + 5000n)/10000n;
    return {...row, rooms, sales, collected:cents(row.collected), tax:cents(row.tax), fee, net:sales-fee};
  });
}

function money(value) {
  const n = value < 0n ? -value : value;
  return (value < 0n ? "−" : "") + (n/100n).toLocaleString("en-US") + "." + String(n%100n).padStart(2,"0");
}

export function CurrencyReport({currency, hotels, settings, update, calculator}) {
  const {rate="0", fixed="0"} = settings;
  const [page,setPage] = useState(0);
  const rows = estimate(hotels, calculator ? rate : "0", calculator ? fixed : "0");
  const total = field => money(rows.reduce((sum,h)=>sum+h[field],0n));
  const pages = Math.ceil(hotels.length / 20);
  const current = Math.min(page, pages-1);
  const hotel = ["Hotel",h=><div><b>{h.name}</b><div>{h.business} · {h.code}{!h.active && " · Inactive now"}</div></div>];
  const audit = ["Night audit",h=><div>
    <b>{h.closed_days === h.month_days ? "Complete" : "Partial"}</b>
    <div>{h.closed_days}/{h.month_days} days closed</div>
    <small>Open day {h.open_day}</small>
  </div>];
  return <Panel title={currency+" · "+hotels.length+(hotels.length===1?" hotel":" hotels")}
    subtitle={calculator ? "This scenario applies the same terms to each listed hotel, including inactive hotels and those with zero sales."
      : "Sales exclude separately posted tax. Guest payments include reversals and can settle earlier stays."}>
    {calculator && <div className="platform-line fee-tools">
      <label>Room commission (%)<input type="number" min="0" max="100" step="0.01" value={rate} onChange={e=>update({rate:e.target.value})}/></label>
      <label>Monthly fee per hotel ({currency})<input type="number" min="0" step="0.01" value={fixed} onChange={e=>update({fixed:e.target.value})}/></label>
      <Button kind="secondary" onClick={()=>update({rate:"0",fixed:"0"})}>Reset</Button>
    </div>}
    {!rows ? <p className="error" role="alert">Enter a rate from 0 to 100 and a nonnegative fee, with up to two decimal places.</p> : <>
      <div className="metrics fee-summary" aria-live="polite">
        <Metric t="Room sales" v={total("rooms")} i="bed" sub="Posted room charges"/>
        <Metric t="All sales" v={total("sales")} i="hotel" sub="Rooms and extras"/>
        {calculator ? <>
          <Metric t="HotelHub estimate" v={total("fee")} i="wallet" sub="Hypothetical fees"/>
          <Metric t="Sales after fees" v={total("net")} sub="Before hotel expenses"/>
        </> : <>
          <Metric t="Guest tax" v={total("tax")} sub="Separate tax lines"/>
          <Metric t="Guest payments" v={total("collected")} i="wallet" sub="Net cash, bank and mobile"/>
        </>}
      </div>
      <Table rows={rows.slice(current*20,current*20+20)} columns={[
        hotel, ["Room sales",h=>money(h.rooms)], ["All sales",h=>money(h.sales)],
        ...(calculator ? [["HotelHub estimate",h=><strong>{money(h.fee)}</strong>],["After fees",h=>money(h.net)]]
          : [["Guest tax",h=>money(h.tax)],["Guest payments",h=>money(h.collected)]]), audit
      ]}/>
      {pages>1 && <div className="platform-line">
        <Button kind="secondary" disabled={!current} onClick={()=>setPage(current-1)}>Previous</Button>
        Page {current+1} of {pages}
        <Button kind="secondary" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</Button>
      </div>}
    </>}
  </Panel>;
}

export function Revenue({api,version,zone,onBack,refresh}) {
  const [calculator,setCalculator] = useState(false);
  const [search,setSearch] = useState("");
  const [settings,setSettings] = useState({});
  const [month,setMonth] = useState(()=>new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit"}).format(new Date()));
  const op = "revenue?month="+encodeURIComponent(month);
  const {data,loading,error} = useData(api,month?[op]:[],version);
  const report = data[op];
  const hotels = report?.businesses.flat() || [];
  const needle = search.trim().toLowerCase();
  const shown = hotels.filter(h=>[h.name,h.code,h.business].some(s=>s.toLowerCase().includes(needle)));
  return <div className="platform-home">
    <PageHead eyebrow="PLATFORM ADMINISTRATION" title="Hotel revenue" description="Monthly postings by hotel business date. Totals include all matching hotels across pages."
      action={<Button kind="secondary" onClick={onBack}>Back to businesses</Button>}/>
    <div className="team-tools">
      <div className="tabs">{["Posted sales","Fee calculator"].map((name,i)=>
        <button key={name} aria-pressed={calculator===!!i} className={calculator===!!i?"active":""} onClick={()=>setCalculator(!!i)}>{name}</button>)}</div>
      <label>Business month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      <label>Find a hotel<input type="search" placeholder="Hotel, business or code" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {search && <button className="text-btn" onClick={()=>setSearch("")}>Clear search</button>}
    </div>
    {calculator && <p className="notice">Simulation only. Combine a fixed fee with a percentage of room sales, or set either to zero. No terms are saved and no hotels are billed.</p>}
    {report && !error && !loading && <p>Updated {new Date(report.as_of).toLocaleString("en-GB",{timeZone:zone})} ({zone})</p>}
    {shown.some(h=>h.closed_days<h.month_days) && !error && !loading && <p className="notice">Partial months can change as nights close. Hotels that opened mid-month may have fewer closed days.</p>}
    {!month ? <p>Choose a month to view hotel revenue.</p> : loading ? <div className="loading-line"/> : error ? <div className="error" role="alert">{error} <Button kind="secondary" onClick={refresh}>Retry</Button></div> :
      !shown.length ? <p className="empty">{hotels.length?"No matching hotels.":"No hotels to report."}</p> :
      [...new Set(shown.map(h=>h.currency))].sort().map(currency=>
        <CurrencyReport key={currency+month+needle} calculator={calculator} currency={currency} hotels={shown.filter(h=>h.currency===currency)}
          settings={settings[currency] || {}}
          update={patch=>setSettings(prev=>({...prev,[currency]:{...prev[currency],...patch}}))}/>)}
  </div>;
}
