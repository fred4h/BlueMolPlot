from openpyxl import Workbook
from openpyxl.chart import ScatterChart, LineChart, BarChart, PieChart, Reference, Series
from openpyxl.chart.error_bar import ErrorBars
from openpyxl.chart.data_source import NumDataSource, NumRef

wb = Workbook()
ws = wb.active
ws.title = "Data"
ws.append(["Time", "Signal A", "Signal B", "Error A", "Group"])
for i in range(1, 11):
    ws.append([i, i * 1.5, 20 - i, 0.2 * i, "g%d" % i])

sc = ScatterChart()
sc.title = "Signals over time"
sc.x_axis.title = "Time (s)"
sc.y_axis.title = "Signal (mV)"
x = Reference(ws, min_col=1, min_row=2, max_row=11)
for col in (2, 3):
    y = Reference(ws, min_col=col, min_row=1, max_row=11)
    s = Series(y, x, title_from_data=True)
    sc.series.append(s)
sc.series[0].graphicalProperties.line.solidFill = "FF0000"
eb = ErrorBars(errDir="y", errValType="cust", plus=NumDataSource(numRef=NumRef(f="'Data'!$D$2:$D$11")), minus=NumDataSource(numRef=NumRef(f="'Data'!$D$2:$D$11")))
sc.series[0].errBars = eb
ws.add_chart(sc, "G2")

bc = BarChart()
bc.type = "col"
bc.grouping = "stacked"; bc.overlap = 100
bc.title = "Stacked"
data = Reference(ws, min_col=2, min_row=1, max_col=3, max_row=11)
cats = Reference(ws, min_col=5, min_row=2, max_row=11)
bc.add_data(data, titles_from_data=True)
bc.set_categories(cats)
ws.add_chart(bc, "G20")

ws2 = wb.create_sheet("Other sheet")
ws2.append(["Name", "Share"])
for n, v in [("a", 3), ("b", 5), ("c", 2)]:
    ws2.append([n, v])
pc = PieChart()
pc.title = "Shares"
pc.add_data(Reference(ws2, min_col=2, min_row=1, max_row=4), titles_from_data=True)
pc.set_categories(Reference(ws2, min_col=1, min_row=2, max_row=4))
ws2.add_chart(pc, "D2")

lc = LineChart()
lc.title = "Log line"
lc.add_data(Reference(ws, min_col=2, min_row=1, max_row=11), titles_from_data=True)
lc.y_axis.scaling.logBase = 10
ws.add_chart(lc, "G38")
wb.save("charts.xlsx")
print("ok")
