import json,re,subprocess
from pathlib import Path
def read(f):return json.loads(Path(f).read_text())
chapters=read('book/chapters.json')
products=read('content/products.json')['products']
docs={p['file'][:-4]:p['text'].splitlines() for f in read('content/documents.json')['folders'] for d in f['docs'] for p in d['pages']}
links=json.loads(subprocess.check_output(['node','-e',Path('assets/sheet-links.js').read_text()+"""
console.log(JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(process.argv[1])).map(k=>[k,sheetLinks(k+'.svg',require('./content/products.json').products)]))))
""",json.dumps(dict.fromkeys(docs))]))
bycode={c:p for p in products for c in p['codes']}
def chunks(a,n):
    assert len(a)%n==0,(a,n)
    return [a[i:i+n] for i in range(0,len(a),n)]
def lights():
    a,b=docs['summary-1'],docs['summary-2']
    indoor=chunks(a[15:15+77][:77],7)
    indoor+=chunks(a[93:149],7)
    outside=chunks(b[15:43],7)
    rest=b[44:b.index('בחניה מוצג חישוב נקודתי בלבד; לא נקבעו במסמך ממוצע ואחידות לכל שטח החניה.')]
    rest.remove('חישוב');outside+=chunks(rest,7)
    k=b.index('BY121P G5 LED150S/840 PSD WB')
    types=chunks(b[k:k+35],5)
    assert sum(int(r[3]) for r in indoor+outside)==336
    assert sum(int(r[4].replace(',','')) for r in indoor+outside)==18387
    return indoor,outside,types
# The table combines consumers sharing a model. Keep their board allocations
# explicit, especially where older manufacturer notes use different quantities.
groups={
 'L-KITCH':('תאורת מטבח ושירות','WT120C G2 LED60S/840 PSU L1500 BN','פירוט בטבלת חלוקת התאורה'),
 'L-GARDEN':('תאורת גן, חניה וגג','BVP167 50W SWB','פירוט בטבלת חלוקת התאורה'),
 'L-HALL':('תאורה כללית באולם','BY121P G5 LED150S/840 PSD WB','DB-HALL'),
 'PN-36':('חדר חתן וכלה ומשרדים','RC132V G4 LED36S/840 PSU W60L60 OC','פירוט בטבלת חלוקת התאורה'),
 'FL-20':('שביל, דרך ורחבת כניסה','BVP167 20W SWB','MSB-AUX'),
 'K04K':('דודי אגירה במטבח ובשטיפה','Ariston PRO1 ECO S 100 / 4015330','DB-KITCHEN × 1, DB-WASH × 1'),
 'AHU_HALL':('מאווררי האולם ואזור ההכנה','ebm-papst K3G630-AR02-01','DB-HVAC'),
}
allocation=[
 ('L-KITCH / L-C01 / L-C02 / L-C03','מטבח ושלושה חדרי קור','DB-KITCHEN','WT-60','54 + 2 + 2 + 2'),
 ('L-WASH','שטיפת כלים','DB-WASH','WT-60','15'),
 ('L-COR1 / L-STAFF','פרוזדור אורחים ומתחם עובדים','DB-WC','WT-60','6 + 6'),
 ('L-S01 / L-COR2','מחסנים ופרוזדור שירות','DB-STORES','WT-60','4 + 2'),
 ('L-TR / L-MSB / L-UPS','שנאי, לוחות ואל־פסק','MSB-AUX','WT-60','2 + 2 + 1'),
 ('L-MV / L-GEN','עתודת מיתוג וחדר גנרטורים','MSB-AUX','WT-60','2 + 6'),
 ('L-GARDEN-B','בר הגן','DB-GARDEN','WT-60','5'),
 ('L-BATH','רחצה בחדר חתן וכלה','DB-HALL','PN-L','2'),
 ('L-WCM / L-WCW','שירותי גברים ונשים','DB-WC','PN-H','16 + 16'),
 ('L-HALL','אולם ראשי','DB-HALL','HB-150','84'),
 ('L-BRIDE','חתן וכלה','DB-HALL','PN-36','4'),
 ('L-OFF1 / L-OFF2','משרדים','DB-OFFICE','PN-36','10 + 10'),
 ('L-GARDEN / L-GARDEN-T','גן ושולחנות','DB-GARDEN','FL-50','20 + 6'),
 ('L-PARK / L-ROOF','חניה וגג','MSB-AUX','FL-50','8 + 15'),
 ('L-PATH / L-ROAD / L-ELEC-ENTRY','שביל, דרך ורחבה','MSB-AUX','FL-20','8 + 12 + 6')]
def loads(n):
    a=docs['table-'+str(n)]
    nums=[a[i-1:i+8] for i,v in enumerate(a) if v in ('1φ','3φ')]
    targets=links['table-'+str(n)]
    assert len(nums)==len(targets)
    for i,(link,vals) in enumerate(zip(targets,nums)):
        c=link['code'];p=bycode.get(c,{})
        codes=' / '.join(p.get('codes',[c]))
        if c=='PN-G6':
            low=i==1
            codes='L-BATH' if low else 'L-WCM / L-WCW'
            kind='רחצת חתן וכלה' if low else 'שירותי אורחים'
            model='RC132V G6 · 911401891185 · '+('Low' if low else 'High')
            board='DB-HALL' if low else 'DB-WC'
        elif c in groups:
            kind,model,board=groups[c]
            if c in ('PN-36','FL-20','L-KITCH','L-GARDEN'):
                codes={'PN-36':'L-BRIDE / L-OFF1 / L-OFF2','FL-20':'L-PATH / L-ROAD / L-ELEC-ENTRY','L-KITCH':'WT-60','L-GARDEN':'FL-50'}[c]
        else:
            kind,model=p['kind'],p['model']
            if c.startswith(('B0','DJ')):board='DB-HALL × 1, DB-GARDEN × 1'
            elif c.startswith(('K','R')):board='DB-KITCHEN'
            elif c in ('W01','W02'):board='DB-WASH'
            elif c=='AV02':board='DB-GARDEN'
            elif c.startswith(('AV','ST','BR')):board='DB-HALL'
            elif c.startswith(('OF','IT')):board='DB-OFFICE'
            elif c=='TOILET_EXTRACT':board='DB-WC'
            elif c=='CL01':board='DB-STORES'
            elif c=='EV01':board='DB-EV'
            elif c.startswith('F'):board='DB-LIFE'
            elif c.startswith('UPS'):board='MSB-AUX'
            else:board='DB-HVAC'
        yield [kind+'\n'+codes+'\n'+board,(model,link['href']),*vals]
