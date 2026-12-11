import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from verify_capture import crc16


class Crc16Tests(unittest.TestCase):
    def test_standard_vector(self):
        self.assertEqual(crc16(b"123456789"), 0x29B1)

    def test_empty_input(self):
        self.assertEqual(crc16(b""), 0xFFFF)
