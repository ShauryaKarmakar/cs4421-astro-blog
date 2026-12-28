"""Makes the PDFs used by the browser tests. All names and amounts are invented.

Needs: pip install reportlab pypdf
"""
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter
from os.path import dirname, abspath

D = dirname(abspath(__file__)) + '/'
def doc(name,pages):
    c=canvas.Canvas(D+name)
    for lines in pages:
        y=800
        for line in lines:
            c.setFont('Helvetica-Bold' if line and line[0]=='B' else 'Helvetica',9)
            for cell in line:
                if cell=='B': continue
                x,t,*r=cell
                (c.drawRightString if r else c.drawString)(x,y,t)
            y-=15
        c.showPage()
    c.save()
H=['B',(40,'Date'),(110,'Transaction details'),(380,'Payments - out',1),(470,'Payments - in',1),(550,'Balance',1)]
doc('bank-date-once-a-day.pdf',[[[(40,'Example Bank')],[(40,'Your Current Account Statement')],[(40,'Statement date 31 Dec 2026')],[],H,
 [(40,'01 Dec 2026'),(110,'BALANCE FORWARD'),(550,'500.00',1)],
 [(40,'02 Dec 2026'),(110,'POS01DEC TESCO STORES'),(380,'25.50',1)],
 [(110,'POS01DEC LUAS'),(380,'4.50',1),(550,'470.00',1)],
 [(40,'05 Dec 2026'),(110,'SALARY ACME LTD'),(470,'1,200.00',1),(550,'1,670.00',1)],[(110,'SUBTOTAL:'),(550,'1,670.00',1)]],
 [H,[(40,'06 Dec 2026'),(110,'RENT DECEMBER'),(380,'650.00',1),(550,'1,020.00',1)],[],[(40,'Invented data for tests.')]]])
R=['B',(40,'Date'),(140,'Description'),(330,'Money out'),(420,'Money in'),(500,'Balance')]
E='€'
doc('bank-with-sections.pdf',[[[(40,'EUR Statement')],[(40,'Generated on the 28 Dec 2026')],[(40,'Balance summary')],
 ['B',(40,'Product'),(170,'Opening balance'),(330,'Money out'),(420,'Money in'),(500,'Closing balance')],
 [(40,'Account (Current Account)'),(170,E+'30.00'),(330,E+'4.03'),(420,E+'20.00'),(500,E+'45.97')],
 [(40,'Account transactions from 1 December 2026 to 28 December 2026')],R,
 [(40,'1 Dec 2026'),(140,'Lidl'),(330,E+'4.03'),(500,E+'25.97')],[(140,'To: Lidl Ireland Ltd, Limerick')],[(140,'Card: 535456******1234')],
 [(40,'2 Dec 2026'),(140,'Payment from Jane'),(420,E+'20.00'),(500,E+'45.97')],[(140,'From: JANE DOE')],
 [(40,'Reverted from 1 December 2026 to 28 December 2026')],['B',(40,'Start date'),(140,'Description'),(330,'Money out'),(420,'Money in')],
 [(40,'3 Dec 2026'),(140,'Refused shop'),(330,E+'70.00')]]])
P=['B',(40,'Symbol'),(100,'Company'),(250,'ISIN'),(345,'Quantity'),(400,'Price'),(460,'Value'),(520,'% of Portfolio')]
doc('holdings-in-dollars.pdf',[[[(40,'Account Statement')],[(40,'Period'),(140,'01 Dec 2026 - 27 Dec 2026')],[(40,'USD Portfolio breakdown')],P,
 [(40,'AAPL'),(100,'Apple'),(250,'US0378331005'),(345,'1.5'),(400,'US$200'),(460,'US$300'),(520,'75%')],
 [(40,'VUSA'),(100,'Vanguard S&P 500 ETF'),(250,'IE00B3XXRP09'),(345,'1'),(400,'US$100.10'),(460,'US$100.10'),(520,'25%')],
 [(40,'Cash value'),(460,'US$12')],[(40,'USD Transactions')],
 ['B',(40,'Date'),(140,'Symbol'),(200,'Type'),(260,'Quantity'),(330,'Price'),(400,'Side'),(460,'Value')],
 [(40,'02 Dec 2026'),(140,'AAPL'),(200,'Trade'),(260,'1'),(330,'US$190'),(400,'Buy'),(460,'US$190')]]])
doc('holdings-with-cost.pdf',[[[(40,'Example holdings as at 30 November 2026')],['B',(40,'Security'),(300,'Quantity',1),(380,'Market value',1),(460,'Cost basis',1)],
 [(40,'Global Bond Fund'),(300,'10',1),(380,'1,050.55',1),(460,'1,000.00',1)],[(40,'Acme plc'),(300,'5',1),(380,'80.00',1),(460,'120.00',1)],[(40,'Total'),(380,'1,130.55',1),(460,'1,120.00',1)]]])
doc('bank-does-not-add-up.pdf',[[[(40,'Example Bank')],H,
 [(40,'01 Dec 2026'),(110,'SHOP ONE'),(380,'10.00',1),(550,'90.00',1)],
 [(40,'02 Dec 2026'),(110,'SHOP TWO'),(380,'10.00',1),(550,'70.00',1)]]])
c=canvas.Canvas(D+'picture-only.pdf'); c.rect(50,50,300,300,fill=1); c.showPage(); c.save()
w=PdfWriter(clone_from=PdfReader(D+'bank-date-once-a-day.pdf')); w.encrypt('secret1',algorithm='RC4-128'); w.write(D+'bank-with-password.pdf')
