import {zipSync,strToU8} from "fflate";
import {typeHeaders,roomHeaders} from "./inventory";

const ns="http://schemas.openxmlformats.org/";
const main=ns+"spreadsheetml/2006/main";
const rel=ns+"officeDocument/2006/relationships";
const escapeXML=value=>String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
function links(entries) {
  return '<Relationships xmlns="'+ns+'package/2006/relationships">'+entries.map(([kind,target],i)=>
    '<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+kind+'" Target="'+target+'"/>').join("")+'</Relationships>';
}
function sheet(rows,validation="") {
  const data=rows.map((row,i)=>'<row r="'+(i+1)+'" ht="21" customHeight="1">'+row.map((v,j)=>
    '<c r="'+String.fromCharCode(65+j)+(i+1)+'" s="'+(i?1:2)+'" t="inlineStr"><is><t>'+escapeXML(v)+'</t></is></c>').join("")+'</row>').join("");
  return '<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews>'+
    '<cols><col min="1" max="3" width="28" customWidth="1" style="1"/></cols><sheetData>'+data+'</sheetData>'+validation+'</worksheet>';
}
const styles='<styleSheet xmlns="'+main+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>'+
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF116C62"/><bgColor indexed="64"/></patternFill></fill></fills>'+
  '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

export function downloadTemplate(creatingTypes,hotel,types) {
  const catalog=types.filter(t=>t.active!==false && t.type_code);
  const names=creatingTypes?["Room types"]:["Rooms","Codes"];
  const validation='<dataValidations count="1"><dataValidation type="list" allowBlank="0" showErrorMessage="1" sqref="B2:B101"><formula1>TypeCodes</formula1></dataValidation></dataValidations>';
  const definitions=creatingTypes?"":'<definedNames><definedName name="TypeCodes">Codes!$A$2:$A$'+(catalog.length+1)+'</definedName></definedNames>';
  const sheets=names.map((name,i)=>'<sheet name="'+name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("");
  const entries=names.map((_,i)=>["worksheet","worksheets/sheet"+(i+1)+".xml"]).concat([["styles","styles.xml"]]);
  const files={
    "_rels/.rels":links([["officeDocument","xl/workbook.xml"]]),
    "[Content_Types].xml":'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      [['sheet.main','workbook.xml'],...entries].map(([type,file])=>'<Override PartName="/xl/'+file+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+type+'+xml"/>').join("")+'</Types>',
    "xl/_rels/workbook.xml.rels":links(entries),
    "xl/workbook.xml":'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+sheets+'</sheets>'+definitions+'</workbook>',
    "xl/styles.xml":styles,
    "xl/worksheets/sheet1.xml":sheet([creatingTypes?typeHeaders:roomHeaders],creatingTypes?"":validation),
  };
  if(!creatingTypes)files["xl/worksheets/sheet2.xml"]=sheet([["Type code","Room type","Hotel"],...catalog.map(t=>[t.type_code,t.name,hotel])]);
  const bytes=zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])));
  const a=document.createElement("a");
  a.download=hotel.replace(/[^\w-]/g,"_")+"-"+names[0]+".xlsx";
  a.href=URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
