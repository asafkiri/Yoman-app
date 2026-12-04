// Coordinates are in the original SVG viewBox. Match products by stable equipment
// code, never by catalog position. The final lighting schedule overrides older models.
function sheetLinks(file, products) {
  const byCode = new Map(products.flatMap(p => p.codes.map(c => [c, p])));
  const search = q => 'https://www.google.com/search?q=' + encodeURIComponent(q);
  const special = {
    'PN-G6': ['Philips RC132V G6 · 911401891185', 'https://www.lighting.philips.co.il/prof/indoor-luminaires/recessed/coreline-panel-gen6/911401891185_EU/product'],
    'PN-36': ['Philips RC132V G4 · 911401878580', 'https://www.elektrika.lv/en/lighting/indoor/led-panels/philips-led-panel-rc132v-g4-oc-led36s-840-psu-w60l60-911401878580'],
    'FL-20': ['Philips BVP167 20W · 911401872386', 'https://www.signify.com/global/prof/outdoor-luminaires/sports-and-area-floodlighting/area-and-recreational-floodlighting/philips-ledinaire-all-in-floodlights/911401872386_EU/product'],
    TR: ['Schneider Trihal EcoDesign', 'https://www.se.com/il/en/download/document/NRJCAT21019EN/'],
    GEN: ['Cummins C440D5', 'https://www.cummins.com/en-na/generators/products/c440d5'],
    T030: ['חיפוש מדריך Cummins T-030', search('Cummins T-030 application manual')],
    totals: ['סיכומי ההספקים בעמודים 6–7', '#/power/table/6'],
    wash: ['חישוב תאורת חדר שטיפת הכלים', '#/lighting/wash'],
    lights: ['טבלת ריכוז התאורה', '#/lighting/summary']
  };
  const links = [];
  function add(code, x, y, w, h) {
    const p = byCode.get(code);
    const [label, href] = special[code] || (p ? [p.model, p.url || search(p.model)] : []);
    if (href) links.push({ code, label, href, x, y, w, h });
  }

  // Top edge of each model cell, followed by the bottom edge of the last cell.
  const rows = {
    'table-1.svg': [[220,'K01'],[253.22,'K02'],[300.67,'K03'],[333.9,'R01'],[414.79,'R03'],[462.24,'R04'],[495.46,'R01D'],[552.76,'R03D'],[610.05,'K04K'],[667.34,'KITCHEN_MAKEUP'],[713.77,'KITCHEN_HOOD_EXTRACT'],[760.2]],
    'table-2.svg': [[152,'L-KITCH'],[497.03,'PN-G6'],[540.23,'PN-G6'],[592.67,'W01'],[664.06,'W02'],[697.29,'B01H'],[749.73]],
    'table-3.svg': [[152,'B02H'],[204.45,'B03H'],[285.34,'AV01'],[318.57,'AV03'],[351.79,'AV04'],[385.02,'DJ1H'],[437.46,'DJ2H'],[489.91,'ST01'],[523.14,'BR01'],[566.33,'L-HALL'],[599.55,'PN-36'],[671.23,'B04H'],[723.67,'AV02'],[756.9]],
    'table-4.svg': [[152,'L-GARDEN'],[242.9,'OF01'],[276.12,'OF02'],[309.34,'OF03'],[342.57,'IT01'],[375.79,'IT02'],[409.02,'TOILET_EXTRACT'],[455.45,'CL01'],[498.64,'H01'],[546.09,'AHU_HALL'],[612.76,'AHU_SERVICE'],[645.99,'CHW_PUMPS'],[693.43,'ERV_HALL'],[740.88]],
    'table-5.svg': [[152,'CW_PUMP'],[199.45,'CT_FAN'],[270.84,'EV01'],[314.03,'F01'],[347.25,'F02'],[380.48,'F03'],[413.7,'F04'],[446.93,'UPS-LOSS'],[480.15,'UPS-CHG'],[513.37,'FL-20'],[598.25]]
  }[file];
  if (rows) rows.slice(0,-1).forEach(([y,code],i) => add(code,555,y,200,rows[i+1][0]-y));

  if (file === 'table-9.svg') {
    ['AV01','AV03','AV04','DJ1H','DJ1G','DJ2H','DJ2G','AV02','OF01','OF02','IT01','IT02']
      .forEach((code,i) => add(code,820,164+i*41.85,130,41.85));
  }
  if (file === 'table-8.svg') {
    add('lights',488,152,650,40);
    ['L-GARDEN','L-GARDEN','lights','L-GARDEN','L-KITCH','L-GARDEN','FL-20']
      .forEach((code,i) => add(code,710,226+i*34,210,32));
  }
  if (file === 'summary-1.svg') {
    add('wash',429,595,139,26);
    ['L-HALL','PN-36','PN-G6','PN-36','PN-G6','PN-G6','PN-G6','L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-KITCH']
      .forEach((code,i) => add(code,302,155+i*28+(i>=11?19:0),74,26));
  }
  if (file === 'summary-2.svg') {
    ['L-KITCH','L-KITCH','L-KITCH','L-KITCH','L-GARDEN','L-GARDEN','L-KITCH','L-GARDEN','L-GARDEN','FL-20','FL-20','FL-20']
      .forEach((code,i) => add(code,302,155+i*25+(i>=4?19:0),74,24));
    ['L-HALL','PN-36','L-KITCH','PN-G6','PN-G6','L-GARDEN','FL-20']
      .forEach((code,i) => add(code,275,530+i*20,293,20));
    add('ST01',225,709,180,20);
    add('F04',225,731,180,20);
  }
  if (file === 'wash-1.svg') add('L-KITCH',31,169,253,38);
  if (file === 'hall-1.svg') {
    add('L-HALL',26,104,220,18);
    add('L-HALL',523,121,50,16);
  }
  if (file === 'parking-1.svg') add('L-GARDEN',50,96,195,22);
  if (file === 'parking-2.svg') {
    add('L-GARDEN',396,124,125,22);
    add('L-GARDEN',22,784,125,20);
  }
  if (file === 'sources-1.svg') {
    add('TR',243,211,174,48);
    add('GEN',243,259,174,48);
    add('GEN',243,307,174,48);
    ['totals','TR','GEN','T030'].forEach((code,i) => add(code,255,748+i*16,315,16));
  }
  return links;
}
