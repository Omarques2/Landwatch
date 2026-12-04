import struct
import tempfile
import unittest
from pathlib import Path
from typing import List, Optional
from unittest.mock import patch

import bulk_ingest


def _write_dbf(path: Path, values: List[bytes], ldid: int = 0) -> None:
    """Minimal dBase III file with a single 40-byte character field."""
    width = 40
    header_len = 32 + 32 + 1
    record_len = 1 + width
    header = bytearray(32)
    header[0] = 0x03
    header[1:4] = bytes([126, 1, 1])
    struct.pack_into("<IHH", header, 4, len(values), header_len, record_len)
    header[29] = ldid
    field = bytearray(32)
    field[0:5] = b"BIOMA"
    field[11] = ord("C")
    field[16] = width
    body = bytearray()
    for value in values:
        body += b" " + value[:width].ljust(width, b" ")
    path.write_bytes(bytes(header) + bytes(field) + b"\x0d" + bytes(body) + b"\x1a")


class DetectShpEncodingTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)
        self.shp = self.dir / "Biomas.shp"
        self.shp.write_bytes(b"")
        env = patch.object(bulk_ingest, "OGR2OGR_ENCODING", "LATIN1")
        env.start()
        self.addCleanup(env.stop)

    def tearDown(self):
        self._tmp.cleanup()

    def _detect(self, preferred: Optional[str] = None):
        return bulk_ingest.detect_shp_encoding(self.shp, preferred_encoding=preferred)

    def test_utf8_accented_dbf_without_cpg_is_detected_as_utf8(self):
        _write_dbf(
            self.dir / "Biomas.dbf",
            ["Amazônia".encode("utf-8"), b"Cerrado", "Mata Atlântica".encode("utf-8")],
        )
        enc, source = self._detect()
        self.assertEqual(enc, "UTF-8")
        self.assertTrue(source.startswith("dbf"), source)

    def test_latin1_accented_dbf_without_cpg_keeps_env_fallback(self):
        _write_dbf(
            self.dir / "Biomas.dbf",
            ["Amazônia".encode("latin1"), "Mata Atlântica".encode("latin1")],
        )
        enc, source = self._detect()
        self.assertEqual(enc, "ISO-8859-1")
        self.assertEqual(source, "env:LANDWATCH_OGR2OGR_ENCODING")

    def test_ascii_only_dbf_without_cpg_keeps_env_fallback(self):
        _write_dbf(self.dir / "Biomas.dbf", [b"Cerrado", b"Pampa"])
        enc, source = self._detect()
        self.assertEqual(enc, "ISO-8859-1")
        self.assertEqual(source, "env:LANDWATCH_OGR2OGR_ENCODING")

    def test_cpg_wins_over_dbf_content(self):
        _write_dbf(self.dir / "Biomas.dbf", ["Amazônia".encode("utf-8")])
        (self.dir / "Biomas.cpg").write_bytes(b"LATIN1")
        enc, source = self._detect()
        self.assertEqual(enc, "ISO-8859-1")
        self.assertEqual(source, "cpg:Biomas.cpg")

    def test_uppercase_cpg_extension_is_honored(self):
        # IBGE Biomas_250mil.zip ships lm_bioma_250.CPG (upper-case extension).
        _write_dbf(self.dir / "Biomas.dbf", ["Amazônia".encode("utf-8")])
        (self.dir / "Biomas.CPG").write_bytes(b"UTF-8")
        enc, source = self._detect()
        self.assertEqual(enc, "UTF-8")
        self.assertEqual(source, "cpg:Biomas.CPG")

    def test_uppercase_dbf_extension_is_sniffed(self):
        _write_dbf(self.dir / "Biomas.DBF", ["Amazônia".encode("utf-8")])
        enc, _source = self._detect()
        self.assertEqual(enc, "UTF-8")

    def test_empty_cpg_falls_through_to_dbf_sniff(self):
        _write_dbf(self.dir / "Biomas.dbf", ["Amazônia".encode("utf-8")])
        (self.dir / "Biomas.cpg").write_bytes(b"")
        enc, _source = self._detect()
        self.assertEqual(enc, "UTF-8")

    def test_car_preferred_utf8_is_kept(self):
        _write_dbf(self.dir / "Biomas.dbf", ["Amazônia".encode("latin1")])
        enc, source = self._detect(preferred="UTF-8")
        self.assertEqual(enc, "UTF-8")
        self.assertEqual(source, "preferred:UTF-8")

    def test_missing_dbf_keeps_env_fallback(self):
        enc, source = self._detect()
        self.assertEqual(enc, "ISO-8859-1")
        self.assertEqual(source, "env:LANDWATCH_OGR2OGR_ENCODING")

    def test_truncated_dbf_does_not_raise(self):
        (self.dir / "Biomas.dbf").write_bytes(b"\x03\x00")
        enc, source = self._detect()
        self.assertEqual(enc, "ISO-8859-1")
        self.assertEqual(source, "env:LANDWATCH_OGR2OGR_ENCODING")


if __name__ == "__main__":
    unittest.main()
