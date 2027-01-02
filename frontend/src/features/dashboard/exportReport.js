import { strToU8, zipSync } from "fflate";
import { reportValue, totals } from "./reportTypes";

const escapeXML = value => String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
  .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

// Use explicit inline strings for guest-provided text, including values starting with "=".
export function workbook(title, subtitle, columns, rows, footer) {
  const strings = [title, subtitle];
  const ns = "http://schemas.openxmlformats.org/";
  const sheetNS = ns + "spreadsheetml/2006/main";
  const relNS = ns + "officeDocument/2006/relationships";
  const rels = (type, target) => '<Relationships xmlns="' + ns + 'package/2006/relationships"><Relationship Id="rId1" Type="' +
    relNS + '/' + type + '" Target="' + target + '"/></Relationships>';
  const grid = [...strings.map(text => [text]), columns, ...rows, ...(footer ? [footer] : [])];
  const last = String.fromCharCode(64 + columns.length);
  const xml = grid.map((row, i) => '<row r="' + (i+1) + '">' + row.map((v,j) => {
    const ref = String.fromCharCode(65+j) + (i+1);
    if (typeof v === "number") return '<c r="' + ref + '"><v>' + v + '</v></c>';
    return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + escapeXML(v) + '</t></is></c>';
  }).join("") + "</row>").join("");
  const widths = columns.map((label,i) => {
    const size = rows.reduce((n,r) => Math.max(n, String(r[i]).length + 3), Math.max(16,label.length + 4));
    return '<col min="' + (i+1) + '" max="' + (i+1) + '" width="' + Math.min(55,size) + '" customWidth="1"/>';
  }).join("");
  return zipSync({
    "[Content_Types].xml": strToU8('<Types xmlns="' + ns + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    "_rels/.rels": strToU8(rels("officeDocument","xl/workbook.xml")),
    "xl/_rels/workbook.xml.rels": strToU8(rels("worksheet","worksheets/sheet1.xml")),
    "xl/workbook.xml": strToU8('<workbook xmlns="' + sheetNS + '" xmlns:r="' + relNS + '"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet xmlns="' + sheetNS + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" state="frozen"/></sheetView></sheetViews><cols>' + widths + '</cols><sheetData>' + xml + '</sheetData><autoFilter ref="A3:' + last + (rows.length+3) + '"/></worksheet>'),
  });
}

export async function exportReport({format,report,rows,hotel,from,to,currency}) {
  const name = report.id + (report.basis ? "-" + report.basis : "") + "-" + from + "-" + to;
  const title = hotel + " - " + report.title;
  const basis = report.basis === "business" ? "Business date" : report.id === "expenses" ? "Paid date" : "Activity date";
  const period = from + " to " + to + (report.financial ? "  /  " + basis + "  /  " + currency : "");
  const labels = report.columns.map(([,label]) => label);
  const sum = totals(report,rows);
  const values = row => report.columns.map(([k]) => reportValue(report,k,row[k],currency,true));
  const body = rows.map(values);
  const footer = report.sums.length ? report.columns.map(([k],i) => i === 0 ? "Total" : sum[k] ?? "") : null;
  if (format === "Excel") {
    const bytes = workbook(title, period + "  /  " + report.description, labels, body, footer);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
    link.download = name + ".xlsx";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  const [{jsPDF},{autoTable}] = await Promise.all([import("jspdf"),import("jspdf-autotable")]);
  const doc = new jsPDF({orientation: labels.length > 5 ? "landscape" : "portrait", unit:"pt"});
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  // Draw non-Latin names with the browser's local fonts instead of replacing glyphs.
  function localText(text,x,y,w,h) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w*3);
    canvas.height = Math.ceil(h*3);
    const ctx = canvas.getContext("2d");
    ctx.scale(3,3);
    ctx.fillStyle = "#153d3b";
    ctx.font = Math.min(h * .68, 16) + "px sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(text,0,h/2,w);
    doc.addImage(canvas,"PNG",x,y,w,h);
  }
  const unicode = text => /[^\x20-\xff]/.test(text);
  const show = row => row.map((v,i) => report.financial && report.sums.includes(report.columns[i][0]) ?
    Number(v).toFixed(2) : String(v));
  autoTable(doc, {
    head:[labels], body:body.map(show), foot:footer ? [show(footer)] : [], showFoot:"lastPage",
    margin:{top:108,left:32,right:32,bottom:42}, styles:{fontSize:9,cellPadding:6},
    headStyles:{fillColor:[20,105,95]},footStyles:{fillColor:[226,241,236],textColor:[15,67,59]},
    willDrawPage: () => {
      localText(title,32,18,width-64,25);
      doc.setFontSize(10).setTextColor(29,79,72).text(period,32,61);
      doc.setFontSize(9).text(doc.splitTextToSize(report.description,width-64),32,79);
    },
    willDrawCell: ({cell,section}) => {
      if (section==="body" && unicode(cell.raw)) cell.text=[];
    },
    didDrawCell: ({cell,section}) => {
      if (section==="body" && unicode(cell.raw)) localText(cell.raw,cell.x+5,cell.y+3,cell.width-10,cell.height-6);
    },
    didDrawPage: ({pageNumber}) => doc.setFontSize(9).setTextColor(68,91,90).text("HotelHub  /  Page " + pageNumber,32,height-18),
  });
  doc.save(name + ".pdf");
}
