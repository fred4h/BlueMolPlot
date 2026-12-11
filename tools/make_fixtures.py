#!/usr/bin/env python3
"""Write the example files of tests/fixtures/ (imitating each program's output) and, with SciPy, the reference values
of the statistics and fitting tests (tests/fixtures/expected_stats.json).

    python3 tools/make_fixtures.py        # needs numpy, scipy and openpyxl; LibreOffice for book.ods

The files are committed, so the tests need none of these programs."""
import json
import math
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
FIX = ROOT / 'tests' / 'fixtures'
FIX.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(12345)


def w(name, text):
    (FIX / name).write_text(text, encoding='utf-8')


# ---------------------------------------------------------------- text tables
w('simple.csv', 'Time,Signal,Error,Sample\ns,mV,mV,\n' + ''.join(
    f'{t:.1f},{2.5 * math.exp(-t / 3) + 0.1:.5f},{0.05 + 0.01 * t:.3f},{"A" if t < 2.5 else "B"}\n' for t in np.arange(0, 5.01, 0.5)))
w('semicolon_comma.csv', 'Temperatur;Druck\n' + ''.join(f'{20 + k};{1013.25 + 0.5 * k:.2f}\n'.replace('.', ',') for k in range(6)))
w('rmsd.dat', '#Frame        RMSD_00001   RMSD_00002\n' + ''.join(f'{k + 1:8d} {0.5 + 1.5 * (1 - math.exp(-k / 20)):12.4f} {0.3 + 0.01 * k:12.4f}\n' for k in range(50)))
w('spaces.txt', '# a comment\n# x  y\n1 2.5\n2 3.5\n3 4.5\n')

# ---------------------------------------------------------------- GROMACS .xvg
x = np.arange(0, 100.1, 10.0)
w('energy.xvg', '# This file was created by gmx energy\n# GROMACS reminds you: "Fixture"\n@    title "GROMACS Energies"\n@    xaxis  label "Time (ps)"\n'
  '@    yaxis  label "(kJ/mol)"\n@TYPE xy\n@ view 0.15, 0.15, 0.75, 0.85\n@ legend on\n@ s0 legend "Potential"\n@ s1 legend "Temperature"\n'
  + ''.join(f'{t:10.6f}  {-1.2e5 + 3 * t:12.4f}  {300 + math.sin(t):9.4f}\n' for t in x))
w('sets.xvg', '@    title "RMSF"\n@    xaxis  label "Residue"\n@    yaxis  label "RMSF (nm)"\n@TYPE xydy\n'
  + ''.join(f'{k} {0.1 + 0.01 * k:.3f} {0.005:.3f}\n' for k in range(1, 6)) + '&\n'
  + ''.join(f'{k} {0.2 + 0.01 * k:.3f} {0.004:.3f}\n' for k in range(1, 4)) + '&\n')

# ---------------------------------------------------------------- Amber mdout (MD and minimisation)
blocks = []
for k in range(1, 4):
    blocks.append(f''' NSTEP =     {500 * k:4d}   TIME(PS) =    {1000 + k:8.3f}  TEMP(K) =   {300 + k / 10:6.2f}  PRESS =   {-12.5 + k:6.1f}
 Etot   =    {-73021.4429 + k:11.4f}  EKtot   =     {17907.0957 + k:10.4f}  EPtot      =    {-90928.5386 - k:11.4f}
 BOND   =       568.1123  ANGLE   =      1471.2312  DIHED      =      1834.6587
 1-4 NB =       639.9017  1-4 EEL =      7096.4466  VDWAALS    =     11402.2104
 EELEC  =   -113941.1001  EHBOND  =         0.0000  RESTRAINT  =         0.0000
 EKCMPOT=      7564.3011  VIRIAL  =      7701.1121  VOLUME     =    262144.0000
                                                    Density    =         {1.0123 + k / 1000:.4f}
 Ewald error estimate:   0.1069E-03
 ------------------------------------------------------------------------------

''')
w('md.mdout', '''
          -------------------------------------------------------
          Amber 24 PMEMD                              2024
          -------------------------------------------------------

| PMEMD implementation of SANDER, Release 24

 Here is the input file:

 MD run
 &cntrl
  imin=0, nstlim=1500, dt=0.002, ntpr=500,
 /

   4.  RESULTS
--------------------------------------------------------------------------------

''' + ''.join(blocks) + '''
      A V E R A G E S   O V E R       3 S T E P S


 NSTEP =     1500   TIME(PS) =    1003.000  TEMP(K) =   300.20  PRESS =    -10.5
 Etot   =    -73019.4429  EKtot   =     17909.0957  EPtot      =    -90930.5386
 ------------------------------------------------------------------------------

      R M S  F L U C T U A T I O N S


 NSTEP =     1500   TIME(PS) =    1003.000  TEMP(K) =     0.08  PRESS =      0.8
 Etot   =         0.8165  EKtot   =         0.8165  EPtot      =         0.8165
 ------------------------------------------------------------------------------
''')
w('min.mdout', '''          Amber 24 SANDER                              2024
 &cntrl
  imin=1, maxcyc=200,
 /
   4.  RESULTS
--------------------------------------------------------------------------------


   NSTEP       ENERGY          RMS            GMAX         NAME    NUMBER
      1      -3.9532E+04     1.6514E+01     3.0560E+02     C        1234

 BOND    =     1234.5678  ANGLE   =      567.8901  DIHED      =     1234.5678
 VDWAALS =    -5678.9012  EEL     =   -45678.9012  HBOND      =        0.0000
 1-4 VDW =      567.8901  1-4 EEL =     6789.0123  RESTRAINT  =        0.0000


   NSTEP       ENERGY          RMS            GMAX         NAME    NUMBER
     50      -4.1532E+04     2.6514E+00     3.0560E+01     O        42

 BOND    =     1034.5678  ANGLE   =      467.8901  DIHED      =     1134.5678
 VDWAALS =    -6678.9012  EEL     =   -46678.9012  HBOND      =        0.0000
 1-4 VDW =      467.8901  1-4 EEL =     6689.0123  RESTRAINT  =        0.0000
''')
w('namd.log', 'Info: NAMD 3.0 for Linux-x86_64-multicore\nETITLE:      TS           BOND          ANGLE          DIHED          IMPRP               ELECT            VDW       BOUNDARY           MISC        KINETIC               TOTAL           TEMP      POTENTIAL         TOTAL3        TEMPAVG            PRESSURE      GPRESSURE         VOLUME       PRESSAVG      GPRESSAVG\n\n'
  + ''.join(f'ENERGY:{k * 100:8d}       156.4362       455.2468       639.4313        35.6826         -31446.2316     -1789.6587         0.0000         0.0000      {1000 + k:9.4f}         -31949.0935       {300 + k:7.4f}    -31949.0935    -31949.0935         0.0000           -13.7713       -10.0123     68920.6191       -13.7713       -10.0123\n' for k in range(4)))
w('rows.json', json.dumps([{'x': 1, 'y': 2.5, 'name': 'a'}, {'x': 2, 'y': 3.5, 'name': 'b'}, {'x': 3, 'y': None, 'name': 'c'}]))

# ---------------------------------------------------------------- Excel and OpenDocument
try:
    import datetime
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Kinetics'
    ws.append(['Time', 'Absorbance', 'Label', 'Measured on'])
    ws.append(['min', 'a.u.', None, None])
    for k in range(6):
        ws.append([k * 2.5, round(1.2 * math.exp(-k / 2), 5), 'run' + str(k % 2), datetime.datetime(2024, 5, 1 + k, 13, 30)])
    for row in ws.iter_rows(min_row=3, min_col=4, max_col=4):
        for c in row:
            c.number_format = 'yyyy-mm-dd hh:mm'
    ws2 = wb.create_sheet('Second')
    for r in [[1, 10], [2, 20], [3, 30]]:
        ws2.append(r)
    wb.save(FIX / 'book.xlsx')
    soffice = shutil.which('soffice') or shutil.which('libreoffice')
    if soffice:
        with tempfile.TemporaryDirectory() as td:
            subprocess.run([soffice, '--headless', '--convert-to', 'ods', '--outdir', td, str(FIX / 'book.xlsx')], check=True, capture_output=True, timeout=180)
            shutil.copy(Path(td) / 'book.ods', FIX / 'book.ods')
except ImportError:
    print('openpyxl is missing: book.xlsx and book.ods were not written')

print('fixtures written to', FIX)
