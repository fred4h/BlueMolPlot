# Synthetic files for tests/test_imports.js: old Excel (.xls), SQLite, MATLAB (.mat v4, v5, v7 compressed, v7.3),
# netCDF (classic, 64-bit offset, netCDF-4) and HDF5 (old and latest formats). Every value follows a formula the test
# knows; tests/fixtures/imports/expected.json holds the ones easier to list.
#   python3 tools/make_import_fixtures.py
# Needs: NumPy, SciPy, LibreOffice (soffice, for the .xls of Excel 97–2003), and the shared libraries of HDF5 1.10+
# (libhdf5_serial.so or libhdf5.so) and matio 1.5 (libmatio.so) for the HDF5, netCDF-4 and MATLAB 7.3 files.
import ctypes, ctypes.util, json, math, os, re, sqlite3, struct, subprocess, tempfile
from pathlib import Path
import numpy as np
import scipy.io

OUT = Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'imports'
OUT.mkdir(parents=True, exist_ok=True)
EXPECTED = {}

# ---------------------------------------------------------------- data shared by several files
N = 12
T = np.arange(N) * 0.5                     # 0, 0.5, … 5.5
SIG = np.round(np.sin(T), 6)
GRID = np.array([[r * 10 + c for c in range(5)] for r in range(4)], float)   # 4 rows × 5 columns: value = 10 r + c
LABELS = ['alpha', 'beta', 'gamma', 'délta µ', '日本']


# ---------------------------------------------------------------- .xls (Excel 97–2003) via LibreOffice
def xls():
    long_text = 'Long text ' + 'abcdefghij' * 900          # 9010 characters: the shared strings cross CONTINUE records
    cf = lambda v: f'<table:table-cell office:value-type="float" office:value="{v!r}"><text:p>{v}</text:p></table:table-cell>'
    ct = lambda s: f'<table:table-cell office:value-type="string"><text:p>{s}</text:p></table:table-cell>'
    cd = lambda d: f'<table:table-cell table:style-name="ce1" office:value-type="date" office:date-value="{d}"><text:p>{d}</text:p></table:table-cell>'
    cb = lambda b: f'<table:table-cell office:value-type="boolean" office:boolean-value="{"true" if b else "false"}"><text:p>{"TRUE" if b else "FALSE"}</text:p></table:table-cell>'
    cfm = lambda f, v: f'<table:table-cell table:formula="of:{f}" office:value-type="float" office:value="{v!r}"><text:p>{v}</text:p></table:table-cell>'
    csf = lambda f: f'<table:table-cell table:formula="of:{f}"/>'    # no cached text: LibreOffice computes it
    rows = ['<table:table-row>' + ''.join(ct(h) for h in ['Time', 'Signal', 'Label', 'When', 'Flag', 'Double', 'Tag']) + '</table:table-row>']
    for k in range(N):
        rows.append('<table:table-row>' + cf(float(T[k])) + cf(float(SIG[k])) + ct(LABELS[k % 5]) + cd(f'2024-03-{k + 1:02d}') + cb(k % 2 == 0)
                    + cfm(f'[.A{k + 2}]*2', float(T[k] * 2)) + csf(f'&quot;id&quot;&amp;{k}') + '</table:table-row>')
    second = ['<table:table-row>' + ''.join(ct(h) for h in ['Integer', 'Hundredths', 'Big', 'Notes']) + '</table:table-row>']
    for a, b, c, d in [(-7, 0.25, 1.5e12, long_text), (123456, -3.75, 6.02214076e23, 'short'), (0, 12.34, -1e-9, 'quote "inside"'), (536870911, 0.01, 2.5, 'tab\tand more')]:
        second.append('<table:table-row>' + cf(a) + cf(b) + cf(c) + ct(d) + '</table:table-row>')
    fods = ('<?xml version="1.0" encoding="UTF-8"?>\n<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
            'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
            'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" '
            'xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" office:version="1.2" office:mimetype="application/vnd.oasis.opendocument.spreadsheet">'
            '<office:styles><number:date-style style:name="N37"><number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/>'
            '<number:text>-</number:text><number:day number:style="long"/></number:date-style></office:styles>'
            '<office:automatic-styles><style:style style:name="ce1" style:family="table-cell" style:parent-style-name="Default" style:data-style-name="N37"/></office:automatic-styles>'
            '<office:body><office:spreadsheet>'
            f'<table:table table:name="Data">{"".join(rows)}</table:table>'
            f'<table:table table:name="Second sheet">{"".join(second)}</table:table>'
            '<table:table table:name="Empty"><table:table-row><table:table-cell/></table:table-row></table:table>'
            '</office:spreadsheet></office:body></office:document>')
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / 'sample.fods'
        src.write_text(fods, encoding='utf-8')
        subprocess.run(['soffice', '--headless', '--calc', '--convert-to', 'xls', '--outdir', d, str(src)], check=True, capture_output=True, timeout=300)
        (OUT / 'sample.xls').write_bytes((Path(d) / 'sample.xls').read_bytes())
    EXPECTED['xls_long_text_length'] = len(long_text)


def cfb(streams):
    """A minimal OLE2 compound file (512-byte sectors) holding the given {name: bytes} streams of 4096 bytes or more."""
    ss, secs, fat, entries = 512, [], [], []
    def add(data):
        start = len(secs)
        data = data + b'\0' * (-len(data) % ss)
        for i in range(0, len(data), ss):
            secs.append(data[i:i + ss]); fat.append(len(secs))
        fat[-1] = 0xFFFFFFFE
        return start
    for name, data in streams.items():
        assert len(data) >= 4096
        entries.append((name, add(data), len(data)))
    def entry(name, typ, start, size, child=0xFFFFFFFF):
        n = (name + '\0').encode('utf-16-le')
        return n + b'\0' * (64 - len(n)) + struct.pack('<HBB3I16sI8s8sII', len(n), typ, 1, 0xFFFFFFFF, 0xFFFFFFFF, child, b'\0' * 16, 0, b'\0' * 8, b'\0' * 8, start, size) + b'\0' * 4
    d = entry('Root Entry', 5, 0xFFFFFFFE, 0, 1 if entries else 0xFFFFFFFF)
    for i, (name, start, size) in enumerate(entries):
        d += entry(name, 2, start, size)
    d += b'\0' * (-len(d) % ss)
    dir_start = add(d)
    nfat = 1
    while (len(secs) + nfat) * 4 > nfat * ss: nfat += 1
    fat_start = len(secs)
    fat.extend([0xFFFFFFFD] * nfat)
    fat.extend([0xFFFFFFFF] * (nfat * ss // 4 - len(fat)))
    fatb = struct.pack('<%dI' % len(fat), *fat)
    for i in range(nfat): secs.append(fatb[i * ss:(i + 1) * ss])
    difat = [fat_start + i for i in range(nfat)] + [0xFFFFFFFF] * (109 - nfat)
    hdr = (bytes([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) + b'\0' * 16 + struct.pack('<HHHHH', 0x3E, 3, 0xFFFE, 9, 6) + b'\0' * 6
           + struct.pack('<IIIIIIIII', 0, nfat, dir_start, 0, 4096, 0xFFFFFFFE, 0, 0xFFFFFFFE, 0) + struct.pack('<109I', *difat))
    return hdr + b''.join(secs)


def biff5():
    """An Excel 5.0/95 workbook (BIFF5), written record by record."""
    rec = lambda t, data: struct.pack('<HH', t, len(data)) + data
    s8 = lambda s: bytes([len(s)]) + s.encode('cp1252')
    s16 = lambda s: struct.pack('<H', len(s)) + s.encode('cp1252')
    xf = lambda fmt, style=False: rec(0xE0, struct.pack('<HHHHHHHH', 0, fmt, 0xFFF5 if style else 0x0001, 0, 0, 0, 0, 0))
    def sheet():
        out = rec(0x809, struct.pack('<HHHH', 0x500, 0x10, 0x0DBB, 0x07CC))
        out += rec(0x204, struct.pack('<HHH', 0, 0, 15) + s16('Name'))
        out += rec(0x204, struct.pack('<HHH', 0, 1, 15) + s16('Value'))
        out += rec(0x204, struct.pack('<HHH', 0, 2, 15) + s16('Day'))
        for r, (nm, v) in enumerate([('café', 1.5), ('naïve', -2.0), ('größe', 1e6)], start=1):
            out += rec(0x204, struct.pack('<HHH', r, 0, 15) + s16(nm))
            out += rec(0x203, struct.pack('<HHHd', r, 1, 15, v))
            out += rec(0x203, struct.pack('<HHHd', r, 2, 16, 45292.0 + r))      # dates (xf 16: format 14)
        rk = lambda i: (i << 2) | 2
        out += rec(0x27E, struct.pack('<HHHI', 4, 1, 15, rk(42)))
        out += rec(0x204, struct.pack('<HHH', 4, 0, 15) + s16('integer'))
        return out + rec(0x0A, b'')
    glob = rec(0x809, struct.pack('<HHHH', 0x500, 0x05, 0x0DBB, 0x07CC)) + rec(0x42, struct.pack('<H', 1252)) + rec(0x22, struct.pack('<H', 0))
    for i in range(16): glob += xf(0, i < 15)
    glob += xf(14)
    bs_pos = len(glob)
    glob += rec(0x85, struct.pack('<IBB', 0, 0, 0) + s8('Café sheet'))
    glob += rec(0x0A, b'')
    sh = sheet()
    book = bytearray(glob + sh)
    struct.pack_into('<I', book, bs_pos + 4, len(glob))
    book += rec(0x0A, b'') * ((4096 - len(book)) // 4 + 1)    # padding records after the last sheet: a stream of 4096 bytes or more
    (OUT / 'biff5.xls').write_bytes(cfb({'Book': bytes(book)}))


# ---------------------------------------------------------------- SQLite
def sqlite():
    p = OUT / 'sample.sqlite'
    if p.exists(): p.unlink()
    c = sqlite3.connect(p)
    c.execute('PRAGMA page_size = 1024')
    c.execute('CREATE TABLE measurements (id INTEGER PRIMARY KEY, time REAL, value DOUBLE, label TEXT, taken DATETIME, raw BLOB)')
    rows = [(i + 1, float(T[i]), float(SIG[i]) if i != 3 else None, LABELS[i % 5], f'2024-03-{i + 1:02d} 12:00:00', bytes(range(i)) if i % 4 == 0 else None) for i in range(N)]
    c.executemany('INSERT INTO measurements VALUES (?, ?, ?, ?, ?, ?)', rows)
    c.execute('CREATE TABLE "pairs ""quoted""" ([key name] TEXT, `count` INTEGER, weight REAL, PRIMARY KEY ([key name])) WITHOUT ROWID')
    c.executemany('INSERT INTO "pairs ""quoted""" VALUES (?, ?, ?)', [(f'k{i:03d}', i * i, i / 8) for i in range(300)])
    c.execute('CREATE TABLE big (n INTEGER, txt TEXT)')
    c.executemany('INSERT INTO big VALUES (?, ?)', [(i, ('x%d-' % i) * (300 if i == 7 else 2)) for i in range(2000)])
    c.execute('CREATE VIEW v AS SELECT time, value FROM measurements')
    c.commit(); c.close()


# ---------------------------------------------------------------- MATLAB
def mat():
    data = {'t': T, 'grid': GRID, 'name': 'BluePlot', 'names': np.array(['one  ', 'two  ', 'three']), 'ints': np.arange(-3, 4, dtype=np.int32),
            'flags': np.array([True, False, True]), 'z': np.array([1 + 2j, 3 - 1j]), 'cube': np.arange(24, dtype=float).reshape(2, 3, 4),
            's': {'a': 1.5, 'b': np.arange(4.0), 'label': 'x'}, 'cells': np.array(['ab', 'cde', 'f'], dtype=object), 'sp': __import__('scipy.sparse').sparse.csc_matrix(np.array([[0, 2.0, 0], [1.0, 0, 0]]))}
    scipy.io.savemat(OUT / 'v5.mat', data, format='5', do_compression=False, oned_as='column')
    scipy.io.savemat(OUT / 'v7.mat', data, format='5', do_compression=True, oned_as='row')
    scipy.io.savemat(OUT / 'v4.mat', {'t': T, 'grid': GRID, 'name': 'BluePlot'}, format='4', oned_as='column')


def mat73():
    lib = ctypes.CDLL(ctypes.util.find_library('matio') or 'libmatio.so.11')
    lib.Mat_CreateVer.restype = ctypes.c_void_p; lib.Mat_CreateVer.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int]
    lib.Mat_VarCreate.restype = ctypes.c_void_p; lib.Mat_VarCreate.argtypes = [ctypes.c_char_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_size_t), ctypes.c_void_p, ctypes.c_int]
    lib.Mat_VarCreateStruct.restype = ctypes.c_void_p; lib.Mat_VarCreateStruct.argtypes = [ctypes.c_char_p, ctypes.c_int, ctypes.POINTER(ctypes.c_size_t), ctypes.POINTER(ctypes.c_char_p), ctypes.c_uint]
    lib.Mat_VarSetStructFieldByName.restype = ctypes.c_void_p; lib.Mat_VarSetStructFieldByName.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t, ctypes.c_void_p]
    lib.Mat_VarSetCell.restype = ctypes.c_void_p; lib.Mat_VarSetCell.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
    lib.Mat_VarWrite.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int]
    lib.Mat_VarFree.argtypes = [ctypes.c_void_p]; lib.Mat_Close.argtypes = [ctypes.c_void_p]
    p = OUT / 'v73.mat'
    if p.exists(): p.unlink()
    m = lib.Mat_CreateVer(str(p).encode(), None, 0x0200)
    keep = []
    def dims(*d): a = (ctypes.c_size_t * len(d))(*d); keep.append(a); return a
    def dbl(name, arr, opt=0):
        arr = np.asfortranarray(np.atleast_2d(np.asarray(arr, float))); keep.append(arr)
        return lib.Mat_VarCreate(name, 6, 9, 2, dims(*arr.shape), arr.ctypes.data, opt)
    def char(name, s):
        a = np.array([ord(ch) for ch in s], np.uint16); keep.append(a)
        return lib.Mat_VarCreate(name, 4, 4, 2, dims(1, len(s)), a.ctypes.data, 0)
    for v in [dbl(b't', T.reshape(-1, 1)), dbl(b'grid', GRID), char(b'name', 'BluePlot')]:
        lib.Mat_VarWrite(m, v, 0); lib.Mat_VarFree(v)
    fields = (ctypes.c_char_p * 2)(b'a', b'b')
    st = lib.Mat_VarCreateStruct(b's', 2, dims(1, 1), fields, 2)
    lib.Mat_VarSetStructFieldByName(st, b'a', 0, dbl(None, [[1.5]]))
    lib.Mat_VarSetStructFieldByName(st, b'b', 0, dbl(None, [[0.0, 1.0, 2.0, 3.0]]))
    lib.Mat_VarWrite(m, st, 0); lib.Mat_VarFree(st)
    cell = lib.Mat_VarCreate(b'cells', 1, 17, 2, dims(1, 2), None, 0)
    lib.Mat_VarSetCell(cell, 0, dbl(None, [[7.0, 8.0]])); lib.Mat_VarSetCell(cell, 1, char(None, 'hi'))
    lib.Mat_VarWrite(m, cell, 0); lib.Mat_VarFree(cell)
    lib.Mat_Close(m)


# ---------------------------------------------------------------- netCDF classic and 64-bit offset (SciPy)
def netcdf_classic():
    for version, fname in [(1, 'classic.nc'), (2, 'offset64.nc')]:
        f = scipy.io.netcdf_file(OUT / fname, 'w', version=version)
        f.title = 'BluePlot test'
        f.createDimension('time', None)
        f.createDimension('lat', 4); f.createDimension('lon', 5); f.createDimension('station', 3); f.createDimension('strlen', 8)
        t = f.createVariable('time', 'd', ('time',)); t.units = 'hours since 2024-01-01'; t[:] = T
        temp = f.createVariable('temp', 'i', ('time',)); temp.units = 'K'; temp.scale_factor = 0.01; temp.add_offset = 273.15; temp._FillValue = np.int32(-999)
        raw = np.round((20 + np.sin(T)) * 100).astype(np.int32); raw[2] = -999; temp[:] = raw
        count = f.createVariable('count', 'i', ('time',)); count[:] = np.arange(N) * 3
        lat = f.createVariable('lat', 'f', ('lat',)); lat.units = 'degrees_north'; lat[:] = [-30, -10, 10, 30]
        lon = f.createVariable('lon', 'f', ('lon',)); lon.units = 'degrees_east'; lon[:] = [0, 2.5, 5, 7.5, 10]
        g = f.createVariable('grid', 'd', ('lat', 'lon')); g.long_name = 'ten rows plus columns'; g[:] = GRID
        st = f.createVariable('station', 'c', ('station', 'strlen'))
        st[:] = np.array([list(s.ljust(8, '\0')) for s in ['Paris', 'Lyon', 'Nice']], 'S1')
        f.close()


# ---------------------------------------------------------------- HDF5 (libhdf5 through ctypes)
class H5:
    def __init__(self):
        name = ctypes.util.find_library('hdf5_serial') or ctypes.util.find_library('hdf5') or 'libhdf5_serial.so.103'
        self.l = l = ctypes.CDLL(name)
        l.H5open()
        hid = ctypes.c_int64
        for fn, res in [('H5Fcreate', hid), ('H5Pcreate', hid), ('H5Screate_simple', hid), ('H5Screate', hid), ('H5Dcreate2', hid), ('H5Gcreate2', hid), ('H5Acreate2', hid),
                        ('H5Tcopy', hid), ('H5Tcreate', hid), ('H5Tvlen_create', hid), ('H5Tarray_create2', hid), ('H5Tenum_create', hid), ('H5Oopen', hid)]:
            getattr(l, fn).restype = res
        self.g = lambda n: ctypes.c_int64.in_dll(l, n).value
        self.DOUBLE, self.FLOAT, self.INT32, self.INT16, self.UINT8, self.INT8, self.INT64 = [self.g(n) for n in ['H5T_NATIVE_DOUBLE_g', 'H5T_NATIVE_FLOAT_g', 'H5T_NATIVE_INT_g', 'H5T_NATIVE_SHORT_g', 'H5T_NATIVE_UCHAR_g', 'H5T_NATIVE_SCHAR_g', 'H5T_NATIVE_LLONG_g']]
        self.F64BE, self.I32BE, self.U16LE = self.g('H5T_IEEE_F64BE_g'), self.g('H5T_STD_I32BE_g'), self.g('H5T_STD_U16LE_g')
        self.C_S1, self.REF_OBJ = self.g('H5T_C_S1_g'), self.g('H5T_STD_REF_OBJ_g')
        self.FAPL, self.FCPL, self.DCPL, self.GCPL = [self.g(n) for n in ['H5P_CLS_FILE_ACCESS_ID_g', 'H5P_CLS_FILE_CREATE_ID_g', 'H5P_CLS_DATASET_CREATE_ID_g', 'H5P_CLS_GROUP_CREATE_ID_g']]
        for fn, args in [('H5Fcreate', [ctypes.c_char_p, ctypes.c_uint, hid, hid]), ('H5Pcreate', [hid]), ('H5Screate_simple', [ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p]), ('H5Screate', [ctypes.c_int]),
                         ('H5Dcreate2', [hid, ctypes.c_char_p, hid, hid, hid, hid, hid]), ('H5Dwrite', [hid, hid, hid, hid, hid, ctypes.c_void_p]), ('H5Gcreate2', [hid, ctypes.c_char_p, hid, hid, hid]),
                         ('H5Acreate2', [hid, ctypes.c_char_p, hid, hid, hid, hid]), ('H5Awrite', [hid, hid, ctypes.c_void_p]), ('H5Tcopy', [hid]), ('H5Tset_size', [hid, ctypes.c_size_t]),
                         ('H5Tset_cset', [hid, ctypes.c_int]), ('H5Tset_strpad', [hid, ctypes.c_int]), ('H5Tcreate', [ctypes.c_int, ctypes.c_size_t]), ('H5Tinsert', [hid, ctypes.c_char_p, ctypes.c_size_t, hid]),
                         ('H5Tvlen_create', [hid]), ('H5Tarray_create2', [hid, ctypes.c_uint, ctypes.c_void_p]), ('H5Tenum_create', [hid]), ('H5Tenum_insert', [hid, ctypes.c_char_p, ctypes.c_void_p]),
                         ('H5Rcreate', [ctypes.c_void_p, hid, ctypes.c_char_p, ctypes.c_int, hid]), ('H5Pset_chunk', [hid, ctypes.c_int, ctypes.c_void_p]), ('H5Pset_deflate', [hid, ctypes.c_uint]),
                         ('H5Pset_shuffle', [hid]), ('H5Pset_fletcher32', [hid]), ('H5Pset_alloc_time', [hid, ctypes.c_int]), ('H5Pset_libver_bounds', [hid, ctypes.c_int, ctypes.c_int]),
                         ('H5Pset_link_creation_order', [hid, ctypes.c_uint]), ('H5Pset_attr_creation_order', [hid, ctypes.c_uint]), ('H5Pset_fill_value', [hid, hid, ctypes.c_void_p]),
                         ('H5Pset_userblock', [hid, ctypes.c_size_t]), ('H5Dclose', [hid]), ('H5Sclose', [hid]), ('H5Tclose', [hid]), ('H5Pclose', [hid]), ('H5Gclose', [hid]), ('H5Aclose', [hid]), ('H5Fclose', [hid])]:
            getattr(l, fn).argtypes = args
        self.keep = []

    def dims(self, shape):
        a = (ctypes.c_uint64 * max(1, len(shape)))(*shape); self.keep.append(a); return a

    def space(self, shape, maxshape=None):
        if shape == (): return self.l.H5Screate(0)
        return self.l.H5Screate_simple(len(shape), self.dims(shape), self.dims([(2 ** 64 - 1 if m is None else m) for m in maxshape]) if maxshape else None)

    def dataset(self, loc, name, arr, ftype, mtype, chunks=None, deflate=None, shuffle=False, fletcher=False, early=False, maxshape=None, fill=None):
        arr = np.ascontiguousarray(arr); self.keep.append(arr)
        dcpl = self.l.H5Pcreate(self.DCPL)
        if chunks: self.l.H5Pset_chunk(dcpl, len(chunks), self.dims(chunks))
        if shuffle: self.l.H5Pset_shuffle(dcpl)
        if deflate is not None: self.l.H5Pset_deflate(dcpl, deflate)
        if fletcher: self.l.H5Pset_fletcher32(dcpl)
        if early: self.l.H5Pset_alloc_time(dcpl, 1)
        if fill is not None: fv = np.array([fill], arr.dtype); self.keep.append(fv); self.l.H5Pset_fill_value(dcpl, mtype, fv.ctypes.data)
        sp = self.space(arr.shape, maxshape)
        d = self.l.H5Dcreate2(loc, name.encode(), ftype, sp, 0, dcpl, 0)
        assert d >= 0, name
        self.l.H5Dwrite(d, mtype, 0, 0, 0, arr.ctypes.data)
        self.l.H5Sclose(sp); self.l.H5Pclose(dcpl)
        return d

    def string_type(self, size, utf8=True):
        t = self.l.H5Tcopy(self.C_S1); self.l.H5Tset_size(t, size)
        if utf8: self.l.H5Tset_cset(t, 1)
        return t

    def attr(self, loc, name, value):
        if isinstance(value, str):
            b = value.encode('utf-8'); t = self.string_type(len(b)); sp = self.l.H5Screate(0); buf = ctypes.create_string_buffer(b, len(b))
        else:
            arr = np.atleast_1d(np.asarray(value, float)); t = self.l.H5Tcopy(self.DOUBLE); sp = self.space(arr.shape) if arr.size > 1 else self.l.H5Screate(0); buf = arr.ctypes.data; self.keep.append(arr)
        a = self.l.H5Acreate2(loc, name.encode(), t, sp, 0, 0)
        self.l.H5Awrite(a, t, buf)
        self.l.H5Aclose(a); self.l.H5Sclose(sp); self.l.H5Tclose(t)

    def vlen_strings(self, loc, name, strings):
        t = self.string_type(ctypes.c_size_t(-1).value)
        arr = (ctypes.c_char_p * len(strings))(*[s.encode('utf-8') for s in strings]); self.keep.append(arr)
        sp = self.space((len(strings),))
        d = self.l.H5Dcreate2(loc, name.encode(), t, sp, 0, 0, 0)
        self.l.H5Dwrite(d, t, 0, 0, 0, arr)
        self.l.H5Dclose(d); self.l.H5Sclose(sp); self.l.H5Tclose(t)


def hdf5():
    h = H5(); l = h.l
    # an old-format file (what h5py writes by default): superblock 0, groups with symbol tables, v1 B-trees
    f = l.H5Fcreate(str(OUT / 'sample.h5').encode(), 2, 0, 0)
    h.attr(f, 'title', 'BluePlot HDF5 test')
    g = l.H5Gcreate2(f, b'data', 0, 0, 0)
    for nm, arr, ft, mt in [('x', T, h.DOUBLE, h.DOUBLE), ('y', SIG.astype(np.float32), h.FLOAT, h.FLOAT), ('n', (np.arange(N) - 5).astype(np.int16), h.INT16, h.INT16)]:
        d = h.dataset(g, nm, arr, ft, mt)
        if nm == 'y': h.attr(d, 'units', 'mV'); h.attr(d, 'long_name', 'signal')
        l.H5Dclose(d)
    l.H5Gclose(g)
    big = np.array([[r * 8 + c + 0.5 for c in range(8)] for r in range(6)])
    l.H5Dclose(h.dataset(f, 'matrix', big, h.F64BE, h.DOUBLE, chunks=(4, 3), deflate=6, shuffle=True))
    l.H5Dclose(h.dataset(f, 'ints_be', np.arange(10, dtype=np.int32) * -7, h.I32BE, h.INT32, chunks=(4,), fletcher=True))
    img = np.array([[[(r * 7 + c) % 256, (r + c * 3) % 256, (r * c) % 256] for c in range(7)] for r in range(5)], np.uint8)
    l.H5Dclose(h.dataset(f, 'image', img, h.UINT8, h.UINT8))
    l.H5Dclose(h.dataset(f, 'scalar', np.array(2.5), h.DOUBLE, h.DOUBLE))
    # a table: compound of a double, a fixed text and an int
    ct = l.H5Tcreate(6, 8 + 8 + 4); s8 = h.string_type(8, False)
    l.H5Tinsert(ct, b't', 0, h.DOUBLE); l.H5Tinsert(ct, b'label', 8, s8); l.H5Tinsert(ct, b'count', 16, h.INT32)
    rec = np.zeros(5, dtype=[('t', '<f8'), ('label', 'S8'), ('count', '<i4')])
    rec['t'] = np.arange(5) * 1.25; rec['label'] = [b'r%d' % i for i in range(5)]; rec['count'] = np.arange(5) ** 2
    l.H5Dclose(h.dataset(f, 'table', rec, ct, ct))
    h.vlen_strings(f, 'names', ['first', 'second', 'trois', 'vier'])
    fixed = np.array([b'one', b'two', b'three'], 'S6')
    l.H5Dclose(h.dataset(f, 'fixed_names', fixed, h.string_type(6, False), h.string_type(6, False)))
    l.H5Fclose(f)

    # the latest format: superblock 3, object headers v2, dense links and attributes, new chunk indexes
    fapl = l.H5Pcreate(h.FAPL); l.H5Pset_libver_bounds(fapl, 2, 2)
    f = l.H5Fcreate(str(OUT / 'latest.h5').encode(), 2, 0, fapl)
    g = l.H5Gcreate2(f, b'many', 0, 0, 0)
    for i in range(12):
        l.H5Dclose(h.dataset(g, 'v%02d' % i, T * i, h.DOUBLE, h.DOUBLE))
    l.H5Gclose(g)
    d = h.dataset(f, 'attrs', T, h.DOUBLE, h.DOUBLE)
    for i in range(12): h.attr(d, 'a%02d' % i, float(i) * 1.5)
    h.attr(d, 'units', 's')
    l.H5Dclose(d)
    l.H5Dclose(h.dataset(f, 'fixed_array', big, h.DOUBLE, h.DOUBLE, chunks=(2, 3), deflate=4))     # fixed array index
    l.H5Dclose(h.dataset(f, 'single_chunk', big, h.DOUBLE, h.DOUBLE, chunks=(6, 8), deflate=1))   # single chunk index
    l.H5Dclose(h.dataset(f, 'implicit', big, h.DOUBLE, h.DOUBLE, chunks=(3, 4), early=True))      # implicit index
    l.H5Dclose(h.dataset(f, 'btree2', big, h.DOUBLE, h.DOUBLE, chunks=(2, 2), maxshape=(None, None)))   # v2 B-tree index
    l.H5Fclose(f); l.H5Pclose(fapl)

    # a netCDF-4 file: dimension scales, DIMENSION_LIST references, creation order tracked (as netCDF-C writes them)
    fcpl = l.H5Pcreate(h.FCPL); l.H5Pset_link_creation_order(fcpl, 3); l.H5Pset_attr_creation_order(fcpl, 3)
    fapl = l.H5Pcreate(h.FAPL); l.H5Pset_libver_bounds(fapl, 0, 1)
    f = l.H5Fcreate(str(OUT / 'netcdf4.nc').encode(), 2, fcpl, fapl)
    h.attr(f, '_NCProperties', 'version=2,netcdf=4.9.2,hdf5=1.10.10')
    h.attr(f, 'title', 'BluePlot netCDF-4 test')
    tm = h.dataset(f, 'time', T, h.DOUBLE, h.DOUBLE); h.attr(tm, 'CLASS', 'DIMENSION_SCALE'); h.attr(tm, 'NAME', 'time'); h.attr(tm, 'units', 'hours')
    xd = h.dataset(f, 'x', np.zeros(5, np.float32), h.FLOAT, h.FLOAT); h.attr(xd, 'CLASS', 'DIMENSION_SCALE'); h.attr(xd, 'NAME', 'This is a netCDF dimension but not a netCDF variable.         5')
    temp = h.dataset(f, 'temp', (20 + np.sin(T)).astype(np.float32), h.FLOAT, h.FLOAT, chunks=(4,), deflate=5, shuffle=True)
    h.attr(temp, 'units', 'degC'); h.attr(temp, '_FillValue', -999.0)
    field = h.dataset(f, 'field', np.array([[i * 10 + j for j in range(5)] for i in range(N)], np.float64), h.DOUBLE, h.DOUBLE)
    h.attr(field, 'long_name', 'a field over time and x')
    hd = h.dataset(f, 'height', np.array(12.5), h.DOUBLE, h.DOUBLE); h.attr(hd, 'units', 'm'); l.H5Dclose(hd)   # (no scalars in the classic files: SciPy writes them over the records)
    # DIMENSION_LIST: for each dimension a variable-length list of object references to its scale
    class HVL(ctypes.Structure): _fields_ = [('len', ctypes.c_size_t), ('p', ctypes.c_void_p)]
    for ds, scales in [(temp, ['time']), (field, ['time', 'x'])]:
        refs = []
        for s in scales:
            r = (ctypes.c_uint64 * 1)(); l.H5Rcreate(r, f, s.encode(), 0, -1); h.keep.append(r); refs.append(r)
        buf = (HVL * len(scales))(*[HVL(1, ctypes.cast(r, ctypes.c_void_p)) for r in refs]); h.keep.append(buf)
        vt = l.H5Tvlen_create(h.REF_OBJ); sp = h.space((len(scales),))
        a = l.H5Acreate2(ds, b'DIMENSION_LIST', vt, sp, 0, 0); l.H5Awrite(a, vt, buf); l.H5Aclose(a); l.H5Sclose(sp); l.H5Tclose(vt)
    for d in [tm, xd, temp, field]: l.H5Dclose(d)
    l.H5Fclose(f); l.H5Pclose(fcpl); l.H5Pclose(fapl)


if __name__ == '__main__':
    xls(); biff5(); sqlite(); mat(); mat73(); netcdf_classic(); hdf5()
    (OUT / 'expected.json').write_text(json.dumps(dict(EXPECTED, t=T.tolist(), sig=SIG.tolist(), grid=GRID.tolist(), labels=LABELS), ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('wrote', sorted(p.name for p in OUT.iterdir()))
